"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { attachments, tags, transactionTags, transactions } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser, type Tx } from "@/lib/actions/as-user";
import { getCurrentUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { listTransactions, type TransactionPage } from "./queries";
import {
  createTransactionSchema,
  transactionFiltersSchema,
  transactionIdSchema,
  updateTransactionSchema,
} from "./schemas";

function refresh() {
  revalidatePath("/", "layout");
}

/** Creates missing tags (case-insensitive) and links exactly `names` to the transaction. */
async function setTags(tx: Tx, householdId: string, transactionId: string, names: string[]) {
  const unique = [...new Map(names.map((n) => [n.trim().toLowerCase(), n.trim()])).values()].filter(Boolean);
  await tx.delete(transactionTags).where(eq(transactionTags.transactionId, transactionId));
  if (unique.length === 0) return;
  await tx
    .insert(tags)
    .values(unique.map((name) => ({ householdId, name })))
    .onConflictDoNothing();
  const rows = await tx
    .select({ id: tags.id })
    .from(tags)
    .where(
      and(
        eq(tags.householdId, householdId),
        inArray(
          sql`lower(${tags.name})`,
          unique.map((n) => n.toLowerCase()),
        ),
      ),
    );
  await tx.insert(transactionTags).values(rows.map((r) => ({ transactionId, tagId: r.id, householdId })));
}

/**
 * Creates a transaction. The id comes from the client, so a retry from the
 * offline queue is a no-op instead of a duplicate.
 */
export async function createTransaction(input: unknown): Promise<ActionResult<{ id: string; duplicate: boolean }>> {
  const parsed = createTransactionSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { tags: tagNames, ...values } = parsed.data;
  const result = await asUser("transactions", async (tx) => {
    const inserted = await tx
      .insert(transactions)
      .values(values)
      .onConflictDoNothing({ target: transactions.id })
      .returning({ id: transactions.id });
    if (inserted.length === 0) return { id: values.id, duplicate: true };
    await setTags(tx, values.householdId, values.id, tagNames);
    return { id: values.id, duplicate: false };
  });
  if (result.ok) refresh();
  return result;
}

export async function updateTransaction(input: unknown): Promise<ActionResult> {
  const parsed = updateTransactionSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { id, tags: tagNames, ...values } = parsed.data;
  const result = await asUser("transactions", async (tx) => {
    const updated = await tx
      .update(transactions)
      .set(values)
      .where(eq(transactions.id, id))
      .returning({ householdId: transactions.householdId });
    if (!updated[0]) throw new ActionError("forbidden");
    await setTags(tx, updated[0].householdId, id, tagNames);
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

async function setDeleted(input: unknown, deleted: boolean): Promise<ActionResult> {
  const parsed = transactionIdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("transactions", async (tx) => {
    const updated = await tx
      .update(transactions)
      .set({ deletedAt: deleted ? new Date() : null })
      .where(eq(transactions.id, parsed.data.id))
      .returning({ id: transactions.id });
    if (updated.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Soft delete (undo with restoreTransaction). */
export async function deleteTransaction(input: unknown): Promise<ActionResult> {
  return setDeleted(input, true);
}

export async function restoreTransaction(input: unknown): Promise<ActionResult> {
  return setDeleted(input, false);
}

/** Next page for the infinite list. */
export async function loadTransactions(input: {
  householdId: string;
  filters: unknown;
  cursor: string | null;
}): Promise<ActionResult<TransactionPage>> {
  const user = await getCurrentUser();
  if (!user) return fail("unauthorized");
  const filters = transactionFiltersSchema.safeParse(input.filters);
  if (!filters.success || typeof input.householdId !== "string") return fail("invalid_input");
  try {
    return ok(await listTransactions(user.claims, input.householdId, filters.data, input.cursor));
  } catch (error) {
    console.error("[transactions] load failed", error);
    return fail("unexpected");
  }
}

export async function deleteAttachment(input: unknown): Promise<ActionResult> {
  const parsed = transactionIdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("attachments", async (tx) => {
    const [row] = await tx
      .select({ storagePath: attachments.storagePath })
      .from(attachments)
      .where(eq(attachments.id, parsed.data.id));
    if (!row) throw new ActionError("not_found");
    const deleted = await tx
      .delete(attachments)
      .where(eq(attachments.id, parsed.data.id))
      .returning({ id: attachments.id });
    if (deleted.length === 0) throw new ActionError("forbidden");
    // Storage RLS re-checks edit rights; the row delete rolls back if this fails.
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.storage.from("attachments").remove([row.storagePath]);
    if (error) throw new Error(`storage remove failed: ${error.message}`);
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}
