import "server-only";
import { eq } from "drizzle-orm";
import { transactionSplits, transactions } from "@/db/schema";
import type { SplitInput } from "@/features/transactions/schemas";
import { ActionError, type Tx } from "@/lib/actions/as-user";
import { equalShares, fixedShares, percentageShares, type Share } from "./shares";

/** Shares for a split input; the server recomputes them so they always add up. */
export function computeShares(amountMinor: number, split: SplitInput): Share[] {
  try {
    switch (split.mode) {
      case "equal":
        return equalShares(
          amountMinor,
          split.members.map((m) => m.userId),
        );
      case "percentage":
        return percentageShares(
          amountMinor,
          split.members.map((m) => ({ userId: m.userId, basisPoints: m.value })),
        );
      case "fixed":
        return fixedShares(
          amountMinor,
          split.members.map((m) => ({ userId: m.userId, shareMinor: m.value })),
        );
    }
  } catch {
    throw new ActionError("invalid_input");
  }
}

/** Replaces the split of a transaction (or removes it when `split` is null). Checked at commit by the database. */
export async function applySplit(
  tx: Tx,
  householdId: string,
  transactionId: string,
  amountMinor: number,
  split: SplitInput | null,
) {
  await tx.delete(transactionSplits).where(eq(transactionSplits.transactionId, transactionId));
  await tx
    .update(transactions)
    .set({ splitMode: split?.mode ?? null })
    .where(eq(transactions.id, transactionId));
  if (!split) return;
  const shares = computeShares(amountMinor, split);
  await tx
    .insert(transactionSplits)
    .values(shares.map((s) => ({ transactionId, householdId, userId: s.userId, shareMinor: s.shareMinor })));
}
