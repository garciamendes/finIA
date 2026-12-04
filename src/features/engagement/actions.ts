"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { challenges } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { monthStart, todayIn } from "@/lib/dates";
import { dropChallengeSchema, startChallengeSchema } from "./schemas";

function refresh() {
  revalidatePath("/", "layout");
}

/** Starts a challenge for the household's current month. Picking the same kind twice is a no-op. */
export async function startChallenge(input: unknown): Promise<ActionResult> {
  const parsed = startChallengeSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, kind, categoryId, target } = parsed.data;
  const result = await asUser("challenges", async (tx) => {
    const [hh] = await tx.execute<{ timezone: string }>(
      sql`select timezone from public.households where id = ${householdId}`,
    );
    if (!hh) throw new ActionError("forbidden");
    const month = monthStart(todayIn(hh.timezone));
    await tx
      .insert(challenges)
      .values({ householdId, month, kind, categoryId, target })
      .onConflictDoNothing({ target: [challenges.householdId, challenges.month, challenges.kind] });
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Gives up on a challenge (removes it). */
export async function dropChallenge(input: unknown): Promise<ActionResult> {
  const parsed = dropChallengeSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("challenges", async (tx) => {
    const rows = await tx.delete(challenges).where(eq(challenges.id, parsed.data.id)).returning({ id: challenges.id });
    if (!rows[0]) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}
