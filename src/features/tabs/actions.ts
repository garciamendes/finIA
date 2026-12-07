"use server";

import { and, count, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { transactionItems, transactions } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser, type Tx } from "@/lib/actions/as-user";
import { addTabItemSchema, convertToTabSchema, createTabSchema, tabItemIdSchema } from "./schemas";

function refresh() {
  revalidatePath("/", "layout");
}

/** The entry behind a tab, checked to be an open (unpaid, live) expense the caller can see. */
async function openTab(tx: Tx, transactionId: string) {
  const [entry] = await tx
    .select({
      householdId: transactions.householdId,
      type: transactions.type,
      paidOn: transactions.paidOn,
      amountMinor: transactions.amountMinor,
      occurredOn: transactions.occurredOn,
      splitMode: transactions.splitMode,
      installmentPlanId: transactions.installmentPlanId,
    })
    .from(transactions)
    .where(and(eq(transactions.id, transactionId), isNull(transactions.deletedAt)));
  if (!entry) throw new ActionError("not_found");
  if (entry.type !== "expense" || entry.splitMode || entry.installmentPlanId) throw new ActionError("invalid_input");
  // Purchases go on the next month's tab once this one is paid.
  if (entry.paidOn) throw new ActionError("tab_paid");
  return entry;
}

/** Notes one purchase on a running tab; the entry's amount becomes the new total. */
export async function addTabItem(input: unknown): Promise<ActionResult<{ totalMinor: number }>> {
  const parsed = addTabItemSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { transactionId, ...item } = parsed.data;
  const result = await asUser("tabs", async (tx) => {
    const entry = await openTab(tx, transactionId);
    const [{ items } = { items: 0 }] = await tx
      .select({ items: count() })
      .from(transactionItems)
      .where(eq(transactionItems.transactionId, transactionId));
    if (items === 0) throw new ActionError("invalid_input");
    await tx.insert(transactionItems).values({ ...item, transactionId, householdId: entry.householdId });
    const [after] = await tx
      .select({ totalMinor: transactions.amountMinor })
      .from(transactions)
      .where(eq(transactions.id, transactionId));
    return { totalMinor: after?.totalMinor ?? 0 };
  });
  if (result.ok) refresh();
  return result;
}

/** Removes a purchase from an open tab. The last one stays (delete the entry instead). */
export async function deleteTabItem(input: unknown): Promise<ActionResult> {
  const parsed = tabItemIdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("tabs", async (tx) => {
    const [item] = await tx
      .select({ transactionId: transactionItems.transactionId })
      .from(transactionItems)
      .where(eq(transactionItems.id, parsed.data.id));
    if (!item) throw new ActionError("not_found");
    await openTab(tx, item.transactionId);
    const deleted = await tx
      .delete(transactionItems)
      .where(eq(transactionItems.id, parsed.data.id))
      .returning({ id: transactionItems.id });
    if (deleted.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Opens a new running tab with its first purchase. */
export async function createTab(input: unknown): Promise<ActionResult<{ id: string; duplicate: boolean }>> {
  const parsed = createTabSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { id, householdId, name, accountId, categoryId, dueOn, isPrivate, first } = parsed.data;
  const result = await asUser("tabs", async (tx) => {
    const inserted = await tx
      .insert(transactions)
      .values({
        id,
        householdId,
        type: "expense",
        amountMinor: first.amountMinor,
        accountId,
        categoryId,
        occurredOn: dueOn,
        description: name,
        isPrivate,
      })
      .onConflictDoNothing({ target: transactions.id })
      .returning({ id: transactions.id });
    if (inserted.length === 0) return { id, duplicate: true };
    await tx.insert(transactionItems).values({ ...first, transactionId: id, householdId });
    return { id, duplicate: false };
  });
  if (result.ok) refresh();
  return result;
}

/** Turns an expense into a running tab: what it was so far becomes the first purchase. */
export async function convertToTab(input: unknown): Promise<ActionResult> {
  const parsed = convertToTabSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { transactionId, occurredOn, note } = parsed.data;
  const result = await asUser("tabs", async (tx) => {
    const entry = await openTab(tx, transactionId);
    const [{ items } = { items: 0 }] = await tx
      .select({ items: count() })
      .from(transactionItems)
      .where(eq(transactionItems.transactionId, transactionId));
    if (items > 0) return;
    await tx.insert(transactionItems).values({
      transactionId,
      householdId: entry.householdId,
      amountMinor: entry.amountMinor,
      occurredOn,
      note,
    });
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}
