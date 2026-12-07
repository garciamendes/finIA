import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { transactions } from "@/db/schema";
import { ActionError, type Tx } from "@/lib/actions/as-user";

/**
 * Changes the amount of an entry a voice command named (ADR-057). It only
 * applies when the entry still has the amount the user was shown, so two quick
 * commands never add on top of a stale value. RLS decides who may edit.
 */
export async function applyAmountEdit(tx: Tx, edit: { transactionId: string; fromMinor: number; toMinor: number }) {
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
