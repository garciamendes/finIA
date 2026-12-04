/** Pure helpers for "mark as paid" (ADR-044). */

export type PayAccount = { id: string; name: string; balanceMinor: number };
export type PayableEntry = {
  id: string;
  amountMinor: number;
  accountId: string;
  occurredOn: string;
  paidOn: string | null;
  affectsBalance: boolean;
  /** What the entry is ("Rent"), shown in the sheet when opened from a list. */
  label?: string | null;
};

/**
 * Balance of `accountId` today if the entry were deducted from `target`
 * (null = not deducted). `balanceMinor` already includes the entry when it is
 * dated up to today and still counts.
 */
export function balanceAfter(
  entry: PayableEntry,
  account: PayAccount,
  today: string,
  target: string | null,
  paidOn: string,
): number {
  const countsNow = entry.affectsBalance && entry.occurredOn <= today && entry.accountId === account.id;
  const willCount = target === account.id && (entry.occurredOn > paidOn ? paidOn : entry.occurredOn) <= today;
  return account.balanceMinor + (countsNow ? entry.amountMinor : 0) - (willCount ? entry.amountMinor : 0);
}
