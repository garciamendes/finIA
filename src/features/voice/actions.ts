"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { withRls } from "@/db/client";
import { profiles, voiceTokens } from "@/db/schema";
import { getCurrentHousehold } from "@/features/households/queries";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { asUser } from "@/lib/actions/as-user";
import { getCurrentUser } from "@/lib/auth/session";
import { ISO_DAY } from "@/lib/dates";
import { MAX_AMOUNT_MINOR } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";
import { applyAmountEdit } from "./apply";
import { assistantNameSchema } from "./schemas";
import { newVoiceToken } from "./token";
import { DEFAULT_ASSISTANT_NAME } from "./wake";

/** Saves the assistant's name; empty (or the app name) goes back to the default. */
export async function setAssistantName(input: unknown): Promise<ActionResult> {
  const parsed = assistantNameSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const name = parsed.data.name.replace(/\s+/g, " ");
  const value = !name || name.toLowerCase() === DEFAULT_ASSISTANT_NAME.toLowerCase() ? null : name;
  const result = await asUser("voice", (tx, user) =>
    tx.update(profiles).set({ assistantName: value }).where(eq(profiles.id, user.id)),
  );
  if (!result.ok) return result;
  revalidatePath("/", "layout");
  return ok();
}

async function currentMember() {
  const user = await getCurrentUser();
  if (!user) return null;
  const { current } = await getCurrentHousehold(user);
  return current ? { user, household: current } : null;
}

/**
 * Creates this member's key for the Siri Shortcut in the current household,
 * replacing any previous one. The plaintext is returned once and never stored.
 */
export async function createVoiceToken(): Promise<ActionResult<{ token: string }>> {
  const member = await currentMember();
  if (!member) return fail("unauthorized");
  if (!can(member.household.role, "transactions.create")) return fail("forbidden");
  const { token, hash } = newVoiceToken();
  try {
    await withRls(member.user.claims, async (tx) => {
      await tx
        .delete(voiceTokens)
        .where(and(eq(voiceTokens.householdId, member.household.id), eq(voiceTokens.userId, member.user.id)));
      await tx
        .insert(voiceTokens)
        .values({ householdId: member.household.id, userId: member.user.id, tokenHash: hash });
    });
  } catch (error) {
    console.error("[voice] could not create key", error);
    return fail("unexpected");
  }
  revalidatePath("/settings/voice");
  return ok({ token });
}

/** Turns the Siri Shortcut off: the old key stops working right away. */
export async function revokeVoiceToken(): Promise<ActionResult> {
  const member = await currentMember();
  if (!member) return fail("unauthorized");
  try {
    await withRls(member.user.claims, (tx) =>
      tx
        .delete(voiceTokens)
        .where(and(eq(voiceTokens.householdId, member.household.id), eq(voiceTokens.userId, member.user.id))),
    );
  } catch (error) {
    console.error("[voice] could not revoke key", error);
    return fail("unexpected");
  }
  revalidatePath("/settings/voice");
  return ok();
}

const editSchema = z.object({
  transactionId: z.uuid(),
  fromMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
  toMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
  /** Day of the purchase when the entry is a running tab. */
  purchaseOn: z.string().regex(ISO_DAY).nullable().optional(),
  /** Turn the plain expense into a running tab first (the user said yes). */
  convert: z.boolean().optional(),
});

/** Confirms "editar padaria para 30" from the quick entry sheet. */
export async function applyEntryEdit(input: unknown): Promise<ActionResult> {
  const parsed = editSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("voice", (tx) => applyAmountEdit(tx, parsed.data));
  if (!result.ok) return result;
  revalidatePath("/", "layout");
  return ok();
}
