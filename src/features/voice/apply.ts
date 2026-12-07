import "server-only";
import { and, count, eq, isNull } from "drizzle-orm";
import { households, transactionItems, transactions } from "@/db/schema";
import { ActionError, type Tx } from "@/lib/actions/as-user";
import { todayIn } from "@/lib/dates";

/**
 * Changes the amount of an entry a voice command named (ADR-058). It only
 * applies when the entry still has the amount the user was shown, so two quick
 * commands never add on top of a stale value. RLS decides who may edit.
 *
 * A running tab (ADR-057) keeps its amount as the sum of its purchases, so a
 * raise ("soma 5 na padaria") is noted as a new purchase of the difference; a
 * tab can't go down by voice, and a paid tab takes no purchases.
 */
export async function applyAmountEdit(tx: Tx, edit: { transactionId: string; fromMinor: number; toMinor: number }) {
  const [{ items } = { items: 0 }] = await tx
    .select({ items: count() })
    .from(transactionItems)
    .where(eq(transactionItems.transactionId, edit.transactionId));
  if (items > 0) return addTabPurchase(tx, edit);

  const updated = await tx
    .update(transactions)
    .set({ amountMinor: edit.toMinor })
    .where(
      and(
        eq(transactions.id, edit.transactionId),
        eq(transactions.amountMinor, edit.fromMinor),
        isNull(transactions.deletedAt),
        isNull(transactions.splitMode),
        isNull(transactions.installmentPlanId),
      ),
    )
    .returning({ id: transactions.id, householdId: transactions.householdId });
  if (!updated[0]) throw new ActionError("not_found");
  return updated[0];
}

async function addTabPurchase(tx: Tx, edit: { transactionId: string; fromMinor: number; toMinor: number }) {
  const [entry] = await tx
    .select({
      id: transactions.id,
      householdId: transactions.householdId,
      amountMinor: transactions.amountMinor,
      paidOn: transactions.paidOn,
      timezone: households.timezone,
    })
    .from(transactions)
    .innerJoin(households, eq(households.id, transactions.householdId))
    .where(and(eq(transactions.id, edit.transactionId), isNull(transactions.deletedAt)));
  if (!entry || entry.amountMinor !== edit.fromMinor) throw new ActionError("not_found");
  if (entry.paidOn) throw new ActionError("tab_paid");
  const delta = edit.toMinor - edit.fromMinor;
  if (delta <= 0) throw new ActionError("invalid_input");
  await tx.insert(transactionItems).values({
    transactionId: entry.id,
    householdId: entry.householdId,
    amountMinor: delta,
    occurredOn: todayIn(entry.timezone),
  });
  return { id: entry.id, householdId: entry.householdId };
}
