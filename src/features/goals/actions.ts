"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { goalContributions, goals } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { notifyGoalProgress } from "@/features/notifications/events";
import { ActionError, asUser, type Tx } from "@/lib/actions/as-user";
import { goalProgress } from "./plan";
import { contributeSchema, createGoalSchema, goalFlagSchema, updateGoalSchema } from "./schemas";

function refresh() {
  revalidatePath("/", "layout");
}

export async function createGoal(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = createGoalSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("goals", async (tx) => {
    await tx.insert(goals).values(parsed.data).onConflictDoNothing({ target: goals.id });
    return { id: parsed.data.id };
  });
  if (result.ok) refresh();
  return result;
}

export async function updateGoal(input: unknown): Promise<ActionResult> {
  const parsed = updateGoalSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { id, ...values } = parsed.data;
  const result = await asUser("goals", async (tx) => {
    const rows = await tx.update(goals).set(values).where(eq(goals.id, id)).returning({ id: goals.id });
    if (!rows[0]) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Pause (`value` true) or resume. */
export async function setGoalPaused(input: unknown): Promise<ActionResult> {
  return setFlag(input, "pausedAt");
}

/** Archive (`value` true) or restore. */
export async function setGoalArchived(input: unknown): Promise<ActionResult> {
  return setFlag(input, "archivedAt");
}

async function setFlag(input: unknown, column: "pausedAt" | "archivedAt"): Promise<ActionResult> {
  const parsed = goalFlagSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("goals", async (tx) => {
    const rows = await tx
      .update(goals)
      .set({ [column]: parsed.data.value ? new Date() : null })
      .where(eq(goals.id, parsed.data.id))
      .returning({ id: goals.id });
    if (!rows[0]) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Adds (or, with a negative amount, takes out) money. Returns whether this completed the goal. */
export async function contribute(input: unknown): Promise<ActionResult<{ completed: boolean }>> {
  const parsed = contributeSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const goalId = parsed.data.goalId;
  const saved = (tx: Tx) =>
    tx
      .select({ n: sql<string>`coalesce(sum(${goalContributions.amountMinor}), 0)` })
      .from(goalContributions)
      .where(eq(goalContributions.goalId, goalId))
      .then((r) => Number(r[0]?.n ?? 0));
  const result = await asUser("goals", async (tx, user) => {
    const [before] = await tx
      .select({
        completedAt: goals.completedAt,
        householdId: goals.householdId,
        name: goals.name,
        targetMinor: goals.targetMinor,
      })
      .from(goals)
      .where(eq(goals.id, goalId));
    if (!before) throw new ActionError("not_found");
    const savedBefore = await saved(tx);
    await tx.insert(goalContributions).values(parsed.data).onConflictDoNothing({ target: goalContributions.id });
    const savedAfter = await saved(tx);
    const [now] = await tx.select({ completedAt: goals.completedAt }).from(goals).where(eq(goals.id, goalId));
    return {
      completed: !before.completedAt && !!now?.completedAt,
      notice: {
        householdId: before.householdId,
        actorId: user.id,
        goalId,
        goalName: before.name,
        beforePercent: goalProgress(savedBefore, before.targetMinor),
        afterPercent: goalProgress(savedAfter, before.targetMinor),
      },
    };
  });
  if (!result.ok) return result;
  refresh();
  const notice = result.data.notice;
  after(() => notifyGoalProgress(notice));
  return ok({ completed: result.data.completed });
}

export async function deleteContribution(input: unknown): Promise<ActionResult> {
  const parsed = z.object({ id: z.uuid() }).safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("goals", async (tx) => {
    const rows = await tx
      .delete(goalContributions)
      .where(eq(goalContributions.id, parsed.data.id))
      .returning({ id: goalContributions.id });
    if (rows.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}
