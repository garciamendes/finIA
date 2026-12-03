import type { Settlement } from "@/features/splits/settle";
import { equalShares, type Share } from "@/features/splits/shares";

/** Who holds the money: one bucket per member (their personal accounts) plus the shared accounts. */
export type WalletBucket =
  { kind: "member"; userId: string; balanceMinor: number } | { kind: "shared"; balanceMinor: number };

export type WalletAccount = {
  ownership: "shared" | "personal";
  ownerUserId: string | null;
  balanceMinor: number;
  archived: boolean;
};

export type HouseholdWallet = {
  totalMinor: number;
  /** Members in the given order (each one, even with no personal account), then shared accounts if any. */
  buckets: WalletBucket[];
};

/**
 * Adds up the household's money by owner. Archived accounts are left out, like
 * on the accounts page; a personal account whose owner left counts as shared.
 */
export function householdWallet(accounts: WalletAccount[], memberIds: string[]): HouseholdWallet {
  const byMember = new Map(memberIds.map((id) => [id, 0]));
  let shared = 0;
  let hasShared = false;
  for (const a of accounts) {
    if (a.archived) continue;
    if (a.ownership === "personal" && a.ownerUserId && byMember.has(a.ownerUserId)) {
      byMember.set(a.ownerUserId, byMember.get(a.ownerUserId)! + a.balanceMinor);
    } else {
      shared += a.balanceMinor;
      hasShared = true;
    }
  }
  const buckets: WalletBucket[] = memberIds.map((userId) => ({
    kind: "member",
    userId,
    balanceMinor: byMember.get(userId)!,
  }));
  if (hasShared) buckets.push({ kind: "shared", balanceMinor: shared });
  return { totalMinor: buckets.reduce((sum, b) => sum + b.balanceMinor, 0), buckets };
}

/**
 * A household bill: an expense split between members, or an expense paid from
 * a shared account. `shares` is empty when it was not split; then everyone who
 * shares the bills takes an equal part.
 */
export type HouseholdBill = { paidBy: string | null; amountMinor: number; shares: Share[] };

export type BillContribution = {
  userId: string;
  /** Bills this member paid, plus settle-ups sent minus settle-ups received. */
  paidMinor: number;
  /** Their part of the bills. */
  shareMinor: number;
  /** paid - share: positive = paid more than their part, negative = still owes. */
  netMinor: number;
};

export type BillsOverview = {
  totalMinor: number;
  members: BillContribution[];
};

/**
 * How much of the period's household bills each member paid compared with
 * their part. `sharers` are the members who split unsplit bills equally (in a
 * stable order, so the leftover cents always go to the same people).
 * Settle-ups in the period count as payments, so paying back a debt brings a
 * member back to even.
 */
export function billContributions(bills: HouseholdBill[], settlements: Settlement[], sharers: string[]): BillsOverview {
  const paid = new Map<string, number>();
  const share = new Map<string, number>();
  const add = (map: Map<string, number>, id: string, delta: number) => map.set(id, (map.get(id) ?? 0) + delta);
  let total = 0;
  for (const bill of bills) {
    const shares = bill.shares.length ? bill.shares : equalShares(bill.amountMinor, sharers);
    if (!shares.length) continue;
    total += bill.amountMinor;
    if (bill.paidBy) add(paid, bill.paidBy, bill.amountMinor);
    for (const s of shares) add(share, s.userId, s.shareMinor);
  }
  for (const s of settlements) {
    add(paid, s.fromUserId, s.amountMinor);
    add(paid, s.toUserId, -s.amountMinor);
  }
  const ids = [...new Set([...sharers, ...share.keys(), ...paid.keys()])];
  const members = ids
    .map((userId) => {
      const p = paid.get(userId) ?? 0;
      const s = share.get(userId) ?? 0;
      return { userId, paidMinor: p, shareMinor: s, netMinor: p - s };
    })
    .filter((m) => sharers.includes(m.userId) || m.paidMinor !== 0 || m.shareMinor !== 0);
  return { totalMinor: total, members };
}

export type ContributionStatus = "even" | "ahead" | "behind";

export function contributionStatus(c: BillContribution): ContributionStatus {
  if (c.netMinor > 0) return "ahead";
  if (c.netMinor < 0) return "behind";
  return "even";
}
