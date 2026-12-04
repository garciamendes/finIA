"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { investmentEntries, investments } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { createInvestmentSchema, investmentFlagSchema, recordEntrySchema, updateInvestmentSchema } from "./schemas";

function refresh() {
  revalidatePath("/", "layout");
}

/** Creates an investment with its first value update. */
export async function createInvestment(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = createInvestmentSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { valueMinor, investedMinor, enteredOn, ...values } = parsed.data;
  const result = await asUser("wealth", async (tx, user) => {
    const rows = await tx
      .insert(investments)
      .values({ ...values, ownerUserId: values.ownership === "personal" ? user.id : null })
      .onConflictDoNothing({ target: investments.id })
      .returning({ id: investments.id });
    if (rows[0]) {
      await tx.insert(investmentEntries).values({
        householdId: values.householdId,
        investmentId: values.id,
        enteredOn,
        valueMinor,
        contributedMinor: investedMinor,
      });
    }
    return { id: values.id };
  });
  if (result.ok) refresh();
  return result;
}

export async function updateInvestment(input: unknown): Promise<ActionResult> {
  const parsed = updateInvestmentSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { id, ...values } = parsed.data;
  const result = await asUser("wealth", async (tx) => {
    const rows = await tx
      .update(investments)
      .set(values)
      .where(eq(investments.id, id))
      .returning({ id: investments.id });
    if (!rows[0]) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Archive (`value` true) or restore. Archived investments leave the net worth. */
export async function setInvestmentArchived(input: unknown): Promise<ActionResult> {
  const parsed = investmentFlagSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("wealth", async (tx) => {
    const rows = await tx
      .update(investments)
      .set({ archivedAt: parsed.data.value ? new Date() : null })
      .where(eq(investments.id, parsed.data.id))
      .returning({ id: investments.id });
    if (!rows[0]) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Deletes an investment and all its updates (for one added by mistake). */
export async function deleteInvestment(input: unknown): Promise<ActionResult> {
  const parsed = z.object({ id: z.uuid() }).safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("wealth", async (tx) => {
    const rows = await tx
      .delete(investments)
      .where(eq(investments.id, parsed.data.id))
      .returning({ id: investments.id });
    if (!rows[0]) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Records what an investment is worth on a day, with money put in or taken out. */
export async function recordInvestmentEntry(input: unknown): Promise<ActionResult> {
  const parsed = recordEntrySchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("wealth", async (tx) => {
    await tx.insert(investmentEntries).values(parsed.data).onConflictDoNothing({ target: investmentEntries.id });
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

export async function deleteInvestmentEntry(input: unknown): Promise<ActionResult> {
  const parsed = z.object({ id: z.uuid() }).safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("wealth", async (tx) => {
    const rows = await tx
      .delete(investmentEntries)
      .where(eq(investmentEntries.id, parsed.data.id))
      .returning({ id: investmentEntries.id });
    if (rows.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}
