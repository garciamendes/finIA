import type { Share } from "./shares";

export type SplitExpense = { paidBy: string; amountMinor: number; shares: Share[] };
/**
 * A row of the settlements table. "payment" (the default): the debtor paid the
 * creditor back. "debt": a debt registered directly, `from` owes `to`.
 */
export type Settlement = { fromUserId: string; toUserId: string; amountMinor: number; kind?: "payment" | "debt" };
export type Debt = { fromUserId: string; toUserId: string; amountMinor: number };

/**
 * Net position of each member: positive means the household owes them,
 * negative means they owe. The payer of a split expense is owed the shares of
 * the others; a payment moves money from the debtor to the creditor, and a
 * registered debt does the opposite (the creditor is owed more).
 */
export function memberBalances(expenses: SplitExpense[], settlements: Settlement[]): Map<string, number> {
  const net = new Map<string, number>();
  const add = (userId: string, delta: number) => net.set(userId, (net.get(userId) ?? 0) + delta);
  for (const expense of expenses) {
    add(expense.paidBy, expense.amountMinor);
    for (const share of expense.shares) add(share.userId, -share.shareMinor);
  }
  for (const s of settlements) {
    const sign = s.kind === "debt" ? -1 : 1;
    add(s.fromUserId, sign * s.amountMinor);
    add(s.toUserId, -sign * s.amountMinor);
  }
  return net;
}

/**
 * Turns balances into the fewest simple payments: the biggest debtor pays the
 * biggest creditor until everyone is even. Ties are broken by user id so the
 * result is stable.
 */
export function simplifyDebts(balances: Map<string, number>): Debt[] {
  const sortDesc = (a: [string, number], b: [string, number]) => b[1] - a[1] || a[0].localeCompare(b[0]);
  const creditors = [...balances].filter(([, v]) => v > 0).sort(sortDesc);
  const debtors = [...balances]
    .filter(([, v]) => v < 0)
    .map(([k, v]) => [k, -v] as [string, number])
    .sort(sortDesc);
  const debts: Debt[] = [];
  let c = 0;
  let d = 0;
  while (c < creditors.length && d < debtors.length) {
    const creditor = creditors[c]!;
    const debtor = debtors[d]!;
    const amount = Math.min(creditor[1], debtor[1]);
    if (amount > 0) debts.push({ fromUserId: debtor[0], toUserId: creditor[0], amountMinor: amount });
    creditor[1] -= amount;
    debtor[1] -= amount;
    if (creditor[1] === 0) c++;
    if (debtor[1] === 0) d++;
  }
  return debts;
}
