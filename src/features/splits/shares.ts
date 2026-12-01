/**
 * Expense splitting between members. Shares are integer minor units that
 * always add up to the amount; leftover cents go to the first members in
 * the given order.
 */

export const SPLIT_MODES = ["equal", "percentage", "fixed"] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];

export type Share = { userId: string; shareMinor: number };

export function equalShares(amountMinor: number, userIds: string[]): Share[] {
  if (userIds.length === 0) return [];
  const base = Math.floor(amountMinor / userIds.length);
  let rest = amountMinor - base * userIds.length;
  return userIds.map((userId) => {
    const extra = rest > 0 ? 1 : 0;
    rest -= extra;
    return { userId, shareMinor: base + extra };
  });
}

/** `basisPoints` add up to 10 000 (100.00%). Uses largest remainders so the total is exact. */
export function percentageShares(amountMinor: number, parts: Array<{ userId: string; basisPoints: number }>): Share[] {
  const total = parts.reduce((sum, p) => sum + p.basisPoints, 0);
  if (total !== 10_000) throw new RangeError("percentages must add up to 100");
  const raw = parts.map((p) => ({ userId: p.userId, exact: (amountMinor * p.basisPoints) / 10_000 }));
  const shares = raw.map((r) => ({ userId: r.userId, shareMinor: Math.floor(r.exact) }));
  let rest = amountMinor - shares.reduce((sum, s) => sum + s.shareMinor, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r.exact - Math.floor(r.exact) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (rest === 0) break;
    shares[i]!.shareMinor += 1;
    rest -= 1;
  }
  return shares;
}

export function fixedShares(amountMinor: number, parts: Share[]): Share[] {
  const total = parts.reduce((sum, p) => sum + p.shareMinor, 0);
  if (total !== amountMinor) throw new RangeError("shares must add up to the amount");
  return parts.map((p) => ({ ...p }));
}

/** Percentages (basis points) of each share, for editing an existing split. */
export function sharesToBasisPoints(
  amountMinor: number,
  shares: Share[],
): Array<{ userId: string; basisPoints: number }> {
  if (amountMinor <= 0) return shares.map((s) => ({ userId: s.userId, basisPoints: 0 }));
  const raw = shares.map((s) => (s.shareMinor * 10_000) / amountMinor);
  const floors = raw.map(Math.floor);
  let rest = 10_000 - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (rest <= 0) break;
    floors[i]! += 1;
    rest -= 1;
  }
  return shares.map((s, i) => ({ userId: s.userId, basisPoints: floors[i]! }));
}
