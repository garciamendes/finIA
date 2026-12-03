"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { SETTLEMENT_KINDS, settlements } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { ISO_DAY } from "@/lib/dates";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

const recordSchema = z
  .object({
    id: z.uuid(),
    householdId: z.uuid(),
    fromUserId: z.uuid(),
    toUserId: z.uuid(),
    kind: z.enum(SETTLEMENT_KINDS).default("payment"),
    amountMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
    settledOn: z.string().regex(ISO_DAY),
    note: z
      .string()
      .trim()
      .max(120)
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .default(null),
  })
  .refine((v) => v.fromUserId !== v.toUserId, "same member");

/**
 * "Settle up" (kind "payment"): one member paid another back. "Register a
 * debt" (kind "debt"): `fromUserId` now owes `toUserId` the amount.
 */
export async function recordSettlement(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = recordSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("settlements", async (tx) => {
    await tx.insert(settlements).values(parsed.data).onConflictDoNothing({ target: settlements.id });
    return { id: parsed.data.id };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function deleteSettlement(input: unknown): Promise<ActionResult> {
  const parsed = z.object({ id: z.uuid() }).safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("settlements", async (tx) => {
    const rows = await tx
      .delete(settlements)
      .where(eq(settlements.id, parsed.data.id))
      .returning({ id: settlements.id });
    if (rows.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) revalidatePath("/", "layout");
  return result.ok ? ok() : result;
}
