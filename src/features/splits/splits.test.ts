import { describe, expect, it } from "vitest";
import { memberBalances, simplifyDebts } from "./settle";
import { equalShares, fixedShares, percentageShares, sharesToBasisPoints } from "./shares";

const sum = (xs: Array<{ shareMinor: number }>) => xs.reduce((a, b) => a + b.shareMinor, 0);

describe("shares", () => {
  it("splits equally with leftover cents to the first members", () => {
    expect(equalShares(1000, ["a", "b", "c"])).toEqual([
      { userId: "a", shareMinor: 334 },
      { userId: "b", shareMinor: 333 },
      { userId: "c", shareMinor: 333 },
    ]);
    expect(equalShares(1000, [])).toEqual([]);
  });
  it("splits by percentage and always adds up", () => {
    const shares = percentageShares(999, [
      { userId: "a", basisPoints: 3333 },
      { userId: "b", basisPoints: 3333 },
      { userId: "c", basisPoints: 3334 },
    ]);
    expect(sum(shares)).toBe(999);
    expect(shares.map((s) => s.shareMinor)).toEqual([333, 333, 333]);
    expect(
      percentageShares(10000, [
        { userId: "a", basisPoints: 6000 },
        { userId: "b", basisPoints: 4000 },
      ]),
    ).toEqual([
      { userId: "a", shareMinor: 6000 },
      { userId: "b", shareMinor: 4000 },
    ]);
    expect(() => percentageShares(100, [{ userId: "a", basisPoints: 5000 }])).toThrow();
  });
  it("accepts fixed amounts only when they add up", () => {
    expect(
      sum(
        fixedShares(500, [
          { userId: "a", shareMinor: 200 },
          { userId: "b", shareMinor: 300 },
        ]),
      ),
    ).toBe(500);
    expect(() => fixedShares(500, [{ userId: "a", shareMinor: 200 }])).toThrow();
  });
  it("converts shares back to percentages that add up to 100%", () => {
    const bps = sharesToBasisPoints(1000, equalShares(1000, ["a", "b", "c"]));
    expect(bps.reduce((a, b) => a + b.basisPoints, 0)).toBe(10000);
  });
});

describe("settle up", () => {
  it("computes who owes whom", () => {
    // Ana paid 120 split equally with Bruno; Bruno paid 40 split equally.
    const balances = memberBalances(
      [
        { paidBy: "ana", amountMinor: 12000, shares: equalShares(12000, ["ana", "bruno"]) },
        { paidBy: "bruno", amountMinor: 4000, shares: equalShares(4000, ["ana", "bruno"]) },
      ],
      [],
    );
    expect(Object.fromEntries(balances)).toEqual({ ana: 4000, bruno: -4000 });
    expect(simplifyDebts(balances)).toEqual([{ fromUserId: "bruno", toUserId: "ana", amountMinor: 4000 }]);
  });
  it("settlements cancel debts", () => {
    const balances = memberBalances(
      [{ paidBy: "ana", amountMinor: 12000, shares: equalShares(12000, ["ana", "bruno"]) }],
      [{ fromUserId: "bruno", toUserId: "ana", amountMinor: 6000 }],
    );
    expect(simplifyDebts(balances)).toEqual([]);
  });
  it("registered debts add to what is owed and payments pay them off", () => {
    // Bruno lent Ana 50, Ana paid back 20.
    const balances = memberBalances(
      [],
      [
        { fromUserId: "ana", toUserId: "bruno", amountMinor: 5000, kind: "debt" },
        { fromUserId: "ana", toUserId: "bruno", amountMinor: 2000, kind: "payment" },
      ],
    );
    expect(Object.fromEntries(balances)).toEqual({ ana: -3000, bruno: 3000 });
    expect(simplifyDebts(balances)).toEqual([{ fromUserId: "ana", toUserId: "bruno", amountMinor: 3000 }]);
  });
  it("a registered debt nets against split expenses", () => {
    // Ana paid 120 split equally (Bruno owes 60), then Ana owes Bruno 100 for rent.
    const balances = memberBalances(
      [{ paidBy: "ana", amountMinor: 12000, shares: equalShares(12000, ["ana", "bruno"]) }],
      [{ fromUserId: "ana", toUserId: "bruno", amountMinor: 10000, kind: "debt" }],
    );
    expect(simplifyDebts(balances)).toEqual([{ fromUserId: "ana", toUserId: "bruno", amountMinor: 4000 }]);
  });
  it("simplifies three-way debts", () => {
    const balances = new Map([
      ["a", 5000],
      ["b", -3000],
      ["c", -2000],
    ]);
    expect(simplifyDebts(balances)).toEqual([
      { fromUserId: "b", toUserId: "a", amountMinor: 3000 },
      { fromUserId: "c", toUserId: "a", amountMinor: 2000 },
    ]);
  });
});
