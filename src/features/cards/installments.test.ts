import { describe, expect, it } from "vitest";
import { installmentDates, splitInstallments } from "./installments";

describe("splitInstallments", () => {
  it("divides evenly when it can", () => {
    expect(splitInstallments(120000, 10)).toEqual(Array(10).fill(12000));
  });
  it("puts the leftover cents in the first installment", () => {
    const parts = splitInstallments(10000, 3);
    expect(parts).toEqual([3334, 3333, 3333]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(10000);
  });
  it("handles amounts smaller than the count", () => {
    expect(splitInstallments(2, 3)).toEqual([2, 0, 0]);
  });
  it("rejects a bad count", () => {
    expect(() => splitInstallments(100, 0)).toThrow();
  });
});

describe("installmentDates", () => {
  it("repeats the day monthly and clamps short months", () => {
    expect(installmentDates("2026-01-31", 3)).toEqual(["2026-01-31", "2026-02-28", "2026-03-31"]);
  });
});
