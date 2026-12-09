"use server";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import {
  attachments,
  installmentPlans,
  recurringRules,
  tags,
  transactionItems,
  transactionTags,
  transactions,
} from "@/db/schema";
import { budgetAlertFor, type BudgetAlert } from "@/features/budgets/alerts";
import { installmentDates, splitInstallments } from "@/features/cards/installments";
import { learnCategory } from "@/features/import/learn";
import { notifyBudgetAlert } from "@/features/notifications/events";
import { applySplit } from "@/features/splits/apply";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser, type Tx } from "@/lib/actions/as-user";
import { getCurrentUser } from "@/lib/auth/session";
import { ISO_DAY } from "@/lib/dates";
import { MAX_AMOUNT_MINOR } from "@/lib/money";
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

export type CreatedEntry = {
  id: string;
  duplicate: boolean;
  /** What quick entry created, so undo removes all of it. */
  kind: "single" | "installments" | "rule";
  budgetAlert: BudgetAlert | null;
};

/**
 * Creates a transaction, an installment purchase or a repeating rule. The id
 * comes from the client (it becomes the transaction, plan or rule id), so a
 * retry from the offline queue is a no-op instead of a duplicate.
 */
export async function createTransaction(input: unknown): Promise<ActionResult<CreatedEntry>> {
  const parsed = createTransactionSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { tags: tagNames, split, installments, repeat, subscription, ...values } = parsed.data;
  const result = await asUser("transactions", async (tx): Promise<CreatedEntry> => {
    if (repeat) {
      const inserted = await tx
        .insert(recurringRules)
        .values({
          id: values.id,
          householdId: values.householdId,
          type: values.type,
          amountMinor: values.amountMinor,
          accountId: values.accountId,
          toAccountId: values.toAccountId,
          categoryId: values.categoryId,
          description: values.description,
          isPrivate: values.isPrivate,
          frequency: repeat,
          startOn: values.occurredOn,
          isSubscription: subscription,
        })
        .onConflictDoNothing({ target: recurringRules.id })
        .returning({ id: recurringRules.id });
      if (inserted.length > 0) await tx.execute(sql`select public.run_due_recurring(${values.householdId})`);
      return { id: values.id, duplicate: inserted.length === 0, kind: "rule", budgetAlert: null };
    }

    if (installments > 1) {
      const inserted = await tx
        .insert(installmentPlans)
        .values({
          id: values.id,
          householdId: values.householdId,
          accountId: values.accountId,
          totalMinor: values.amountMinor,
          installments,
          firstOn: values.occurredOn,
          description: values.isPrivate ? null : values.description,
        })
        .onConflictDoNothing({ target: installmentPlans.id })
        .returning({ id: installmentPlans.id });
      if (inserted.length === 0) return { id: values.id, duplicate: true, kind: "installments", budgetAlert: null };
      const amounts = splitInstallments(values.amountMinor, installments);
      const dates = installmentDates(values.occurredOn, installments);
      const rows = await tx
        .insert(transactions)
        .values(
          amounts.map((amountMinor, i) => ({
            ...values,
            id: undefined,
            amountMinor,
            occurredOn: dates[i]!,
            installmentPlanId: values.id,
            installmentNumber: i + 1,
          })),
        )
        .returning({ id: transactions.id });
      for (const row of rows) await setTags(tx, values.householdId, row.id, tagNames);
      const budgetAlert = await budgetAlertFor(tx, values.householdId, values.categoryId, dates[0]!, amounts[0]!);
      return { id: values.id, duplicate: false, kind: "installments", budgetAlert };
    }

    const inserted = await tx
      .insert(transactions)
      .values(values)
      .onConflictDoNothing({ target: transactions.id })
      .returning({ id: transactions.id });
    if (inserted.length === 0) return { id: values.id, duplicate: true, kind: "single", budgetAlert: null };
    await setTags(tx, values.householdId, values.id, tagNames);
    await learnCategory(tx, values);
    if (split) await applySplit(tx, values.householdId, values.id, values.amountMinor, split);
    const budgetAlert =
      values.type === "expense"
        ? await budgetAlertFor(tx, values.householdId, values.categoryId, values.occurredOn, values.amountMinor)
        : null;
    return { id: values.id, duplicate: false, kind: "single", budgetAlert };
  });
  if (result.ok) {
    refresh();
    const alert = result.data.budgetAlert;
    if (alert) {
      const user = await getCurrentUser();
      if (user) after(() => notifyBudgetAlert(values.householdId, user.id, values.occurredOn, alert));
    }
  }
  return result;
}

const undoSchema = z.object({ id: z.uuid(), kind: z.enum(["single", "installments", "rule"]) });

/** Undo of a quick entry: removes the transaction, every installment, or the rule and what it posted. */
export async function undoQuickEntry(input: unknown): Promise<ActionResult> {
  const parsed = undoSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { id, kind } = parsed.data;
  const result = await asUser("transactions", async (tx) => {
    const now = new Date();
    if (kind === "rule") {
      const rule = await tx
        .update(recurringRules)
        .set({ deletedAt: now })
        .where(eq(recurringRules.id, id))
        .returning({ id: recurringRules.id });
      if (rule.length === 0) throw new ActionError("forbidden");
    }
    const column =
      kind === "single"
        ? transactions.id
        : kind === "installments"
          ? transactions.installmentPlanId
          : transactions.recurringRuleId;
    const updated = await tx
      .update(transactions)
      .set({ deletedAt: now })
      .where(and(eq(column, id), isNull(transactions.deletedAt)))
      .returning({ id: transactions.id });
    if (kind !== "rule" && updated.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

export async function updateTransaction(input: unknown): Promise<ActionResult<{ budgetAlert: BudgetAlert | null }>> {
  const parsed = updateTransactionSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { id, tags: tagNames, split, ...values } = parsed.data;
  const result = await asUser("transactions", async (tx) => {
    const [before] = await tx
      .select({
        amountMinor: transactions.amountMinor,
        categoryId: transactions.categoryId,
        occurredOn: transactions.occurredOn,
      })
      .from(transactions)
      .where(eq(transactions.id, id));
    if (!before) throw new ActionError("not_found");
    // A running tab's amount is the sum of its purchases (ADR-057): keep it, and it cannot be split.
    const [tabItem] = await tx
      .select({ id: transactionItems.id })
      .from(transactionItems)
      .where(eq(transactionItems.transactionId, id))
      .limit(1);
    if (tabItem) {
      if (split || values.type !== "expense") throw new ActionError("invalid_input");
      values.amountMinor = before.amountMinor;
    }
    // Clear the split first so the new amount is never checked against old shares.
    const updated = await tx
      .update(transactions)
      .set({ ...values, splitMode: null })
      .where(eq(transactions.id, id))
      .returning({ householdId: transactions.householdId });
    if (!updated[0]) throw new ActionError("forbidden");
    const householdId = updated[0].householdId;
    await setTags(tx, householdId, id, tagNames);
    await applySplit(tx, householdId, id, values.amountMinor, split);
    // A changed category is a correction: remember it for this merchant.
    if (before.categoryId !== values.categoryId) await learnCategory(tx, { ...values, householdId });
    const sameBucket =
      before.categoryId === values.categoryId && before.occurredOn.slice(0, 7) === values.occurredOn.slice(0, 7);
    const added = sameBucket ? values.amountMinor - before.amountMinor : values.amountMinor;
    const budgetAlert =
      values.type === "expense"
        ? await budgetAlertFor(tx, householdId, values.categoryId, values.occurredOn, added)
        : null;
    return { budgetAlert, householdId };
  });
  if (!result.ok) return result;
  refresh();
  const alert = result.data.budgetAlert;
  if (alert) {
    const user = await getCurrentUser();
    if (user) after(() => notifyBudgetAlert(result.data.householdId, user.id, values.occurredOn, alert));
  }
  return ok({ budgetAlert: alert });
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

const markPaidSchema = z.object({
  id: z.uuid(),
  paidOn: z.string().regex(ISO_DAY),
  /** True: the amount comes out of `accountId`'s balance. False: paid outside the wallet. */
  deduct: z.boolean(),
  accountId: z.uuid().nullable().default(null),
  /** The amount actually paid, when it differs (not for running tabs, whose amount is their purchases). */
  amountMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR).nullable().default(null),
});

/**
 * "Mark as paid" on an expense (also the "Did you pay it?" answer, ADR-061). Deducting moves a bill typed in ahead of time
 * to the payment day (so the balance drops now) and can switch the account it
 * came out of; not deducting keeps it in reports but out of account balances.
 */
export async function markTransactionPaid(input: unknown): Promise<ActionResult> {
  const parsed = markPaidSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { id, paidOn, deduct, accountId, amountMinor } = parsed.data;
  const result = await asUser("transactions", async (tx) => {
    const [before] = await tx
      .select({ type: transactions.type, occurredOn: transactions.occurredOn, amountMinor: transactions.amountMinor })
      .from(transactions)
      .where(and(eq(transactions.id, id), isNull(transactions.deletedAt)));
    if (!before) throw new ActionError("not_found");
    if (before.type !== "expense") throw new ActionError("invalid_input");
    const updated = await tx
      .update(transactions)
      .set({
        paidOn,
        affectsBalance: deduct,
        awaitingReceipt: false,
        ...(amountMinor && amountMinor !== before.amountMinor ? { amountMinor } : {}),
        ...(deduct && accountId ? { accountId } : {}),
        ...(deduct && before.occurredOn > paidOn ? { occurredOn: paidOn } : {}),
      })
      .where(eq(transactions.id, id))
      .returning({ id: transactions.id });
    if (updated.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/**
 * Undoes "mark as paid". A bill that came from a rule or was typed in ahead of
 * time waits for "Did you pay it?" again (out of the balance, ADR-061); one
 * typed in on its day counts again as before. Card purchases never wait.
 */
export async function unmarkTransactionPaid(input: unknown): Promise<ActionResult> {
  const parsed = transactionIdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("transactions", async (tx) => {
    const updated = await tx
      .update(transactions)
      .set({
        paidOn: null,
        affectsBalance: true,
        awaitingReceipt: sql`${transactions.recurringRuleId} is not null or ${transactions.occurredOn} > (
          select (${transactions.createdAt} at time zone h.timezone)::date from public.households h
          where h.id = ${transactions.householdId})`,
      })
      .where(eq(transactions.id, parsed.data.id))
      .returning({ id: transactions.id });
    if (updated.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

const confirmReceiptSchema = z.object({
  id: z.uuid(),
  receivedOn: z.string().regex(ISO_DAY),
  accountId: z.uuid(),
  amountMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
});

/**
 * "Yes, I received it" on an expected income (ADR-059): it moves to the day it
 * arrived (never later than today), to the account it landed in and to the
 * amount that came in, and starts counting in the balance.
 */
export async function confirmReceipt(input: unknown): Promise<ActionResult> {
  const parsed = confirmReceiptSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { id, receivedOn, accountId, amountMinor } = parsed.data;
  const result = await asUser("transactions", async (tx) => {
    const [before] = await tx.execute<{ type: string; today: string }>(sql`
      select t.type, (now() at time zone h.timezone)::date::text as today
      from public.transactions t join public.households h on h.id = t.household_id
      where t.id = ${id} and t.deleted_at is null`);
    if (!before) throw new ActionError("not_found");
    if (before.type !== "income" || receivedOn > before.today) throw new ActionError("invalid_input");
    const updated = await tx
      .update(transactions)
      .set({ awaitingReceipt: false, occurredOn: receivedOn, accountId, amountMinor })
      .where(eq(transactions.id, id))
      .returning({ id: transactions.id });
    if (updated.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

const awaitingSchema = z.object({ id: z.uuid(), awaiting: z.boolean() });

/** Undo a confirmation, or ask again for an income or bill that already counts (ADR-059, ADR-061). */
export async function setAwaitingReceipt(input: unknown): Promise<ActionResult> {
  const parsed = awaitingSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("transactions", async (tx) => {
    const updated = await tx
      .update(transactions)
      .set({ awaitingReceipt: parsed.data.awaiting })
      .where(
        and(
          eq(transactions.id, parsed.data.id),
          inArray(transactions.type, ["income", "expense"]),
          isNull(transactions.deletedAt),
          isNull(transactions.paidOn),
        ),
      )
      .returning({ id: transactions.id });
    if (updated.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}
