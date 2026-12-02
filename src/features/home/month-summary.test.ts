import { describe, expect, it } from "vitest";
import { monthSummary, summaryBar } from "./month-summary";

describe("monthSummary", () => {
  it("counts only what is due until the month's last day", () => {
    const s = monthSummary({
      today: "2026-12-02",
      liquidMinor: 500_000,
      spentMinor: 120_000,
      upcoming: [
        { dueOn: "2026-11-28", amountMinor: 30_000, direction: "out" }, // overdue card bill
        { dueOn: "2026-12-05", amountMinor: 150_000, direction: "out" },
        { dueOn: "2026-12-31", amountMinor: 9_990, direction: "out" },
        { dueOn: "2027-01-05", amountMinor: 150_000, direction: "out" },
        { dueOn: "2026-12-20", amountMinor: 400_000, direction: "in" },
        { dueOn: "2026-12-10", amountMinor: 50_000, direction: "none" },
      ],
    });
    expect(s).toEqual({ spentMinor: 120_000, toPayMinor: 189_990, toReceiveMinor: 400_000, leftMinor: 710_010 });
  });

  it("works with only scheduled bills and no balance", () => {
    const s = monthSummary({
      today: "2026-12-30",
      liquidMinor: 0,
      spentMinor: 0,
      upcoming: [{ dueOn: "2026-12-31", amountMinor: 150_000, direction: "out" }],
    });
    expect(s.toPayMinor).toBe(150_000);
    expect(s.leftMinor).toBe(-150_000);
  });
});

describe("summaryBar", () => {
  it("splits the bar and ignores a negative leftover", () => {
    expect(summaryBar({ spentMinor: 300, toPayMinor: 200, toReceiveMinor: 0, leftMinor: 500 })).toEqual({
      spent: 30,
      toPay: 20,
      left: 50,
    });
    expect(summaryBar({ spentMinor: 100, toPayMinor: 300, toReceiveMinor: 0, leftMinor: -50 })).toEqual({
      spent: 25,
      toPay: 75,
      left: 0,
    });
    expect(summaryBar({ spentMinor: 0, toPayMinor: 0, toReceiveMinor: 0, leftMinor: 0 })).toEqual({
      spent: 0,
      toPay: 0,
      left: 0,
    });
  });
});
