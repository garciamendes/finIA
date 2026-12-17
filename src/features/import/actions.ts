"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { importBatches, transactions } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { reapplyBankBalance } from "@/features/bank/connection";
import { commitRows, prepareRows, type ImportResult, type PreparedImport } from "./core";
import { commitImportSchema, importBatchIdSchema, prepareImportSchema } from "./schemas";

export type { PreparedImport, ImportResult } from "./core";

/**
 * Checks parsed statement lines against the account (duplicates) and
 * suggests a category for each. Nothing is written.
 */
export async function prepareImport(input: unknown): Promise<ActionResult<PreparedImport>> {
  const parsed = prepareImportSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, accountId, rows } = parsed.data;
  return asUser("import", (tx) => prepareRows(tx, householdId, accountId, rows));
}

/** Creates the chosen lines as entries in one transaction (see `commitRows`). */
export async function commitImport(input: unknown): Promise<ActionResult<ImportResult>> {
  const parsed = commitImportSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("import", async (tx) => {
    const committed = await commitRows(tx, parsed.data);
    // Lines read from the bank: its balance already counts them, so make the
    // account match it again (ADR-063).
    if (parsed.data.source === "bank") await reapplyBankBalance(tx, parsed.data.householdId, parsed.data.accountId);
    return committed;
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

/** Removes every entry an import created (soft delete) and marks it undone. */
export async function undoImport(input: unknown): Promise<ActionResult<{ removed: number }>> {
  const parsed = importBatchIdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("import", async (tx) => {
    const batch = await tx
      .update(importBatches)
      .set({ undoneAt: new Date() })
      .where(and(eq(importBatches.id, parsed.data.id), isNull(importBatches.undoneAt)))
      .returning({ id: importBatches.id });
    if (!batch[0]) throw new ActionError("forbidden");
    const removed = await tx
      .update(transactions)
      .set({ deletedAt: new Date() })
      .where(and(eq(transactions.importBatchId, parsed.data.id), isNull(transactions.deletedAt)))
      .returning({ id: transactions.id });
    return { removed: removed.length };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result.ok ? ok(result.data) : result;
}
