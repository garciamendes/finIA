"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { recurringRules } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { createRuleSchema, pauseRuleSchema, ruleIdSchema, updateRuleSchema } from "./schemas";

function refresh() {
  revalidatePath("/", "layout");
}

/** Creates a rule and posts any occurrence already due (start date today or earlier). */
export async function createRule(input: unknown): Promise<ActionResult<{ id: string; posted: number }>> {
  const parsed = createRuleSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("recurring", async (tx) => {
    await tx.insert(recurringRules).values(parsed.data).onConflictDoNothing({ target: recurringRules.id });
    const [row] = await tx.execute<{ posted: number }>(
      sql`select public.run_due_recurring(${parsed.data.householdId}) as posted`,
    );
    return { id: parsed.data.id, posted: Number(row?.posted ?? 0) };
  });
  if (result.ok) refresh();
  return result;
}

/** Changes amount, accounts, category, description, privacy or end date. Entries already posted keep their values. */
export async function updateRule(input: unknown): Promise<ActionResult> {
  const parsed = updateRuleSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { id, ...values } = parsed.data;
  const result = await asUser("recurring", async (tx) => {
    const rows = await tx.update(recurringRules).set(values).where(eq(recurringRules.id, id)).returning({
      householdId: recurringRules.householdId,
    });
    if (!rows[0]) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Pause or resume. Resuming posts what became due while paused. */
export async function setRulePaused(input: unknown): Promise<ActionResult<{ posted: number }>> {
  const parsed = pauseRuleSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("recurring", async (tx) => {
    const rows = await tx
      .update(recurringRules)
      .set({ pausedAt: parsed.data.paused ? new Date() : null })
      .where(eq(recurringRules.id, parsed.data.id))
      .returning({ householdId: recurringRules.householdId });
    if (!rows[0]) throw new ActionError("forbidden");
    if (parsed.data.paused) return { posted: 0 };
    const [row] = await tx.execute<{ posted: number }>(
      sql`select public.run_due_recurring(${rows[0].householdId}) as posted`,
    );
    return { posted: Number(row?.posted ?? 0) };
  });
  if (result.ok) refresh();
  return result;
}

/** Stops the rule for good. Entries it already posted stay. */
export async function deleteRule(input: unknown): Promise<ActionResult> {
  const parsed = ruleIdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("recurring", async (tx) => {
    const rows = await tx
      .update(recurringRules)
      .set({ deletedAt: new Date() })
      .where(eq(recurringRules.id, parsed.data.id))
      .returning({ id: recurringRules.id });
    if (rows.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}
