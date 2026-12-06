import { describe, expect, it } from "vitest";
import { cashRunway, monthSummary, summaryBar } from "./month-summary";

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

describe("cashRunway", () => {
  it("spends the everyday average on each day after today", () => {
    const r = cashRunway({
      today: "2026-12-05",
      liquidMinor: 100_000,
      dailySpendMinor: 5_000,
      upcoming: [
        { dueOn: "2026-12-10", amountMinor: 60_000, direction: "out" },
        { dueOn: "2026-12-20", amountMinor: 300_000, direction: "in" },
      ],
    });
    // Dec 19: 100k − 60k − 14 days × 5k.
    expect(r).toEqual({ untilOn: "2026-12-19", incomeOn: "2026-12-20", lowMinor: -30_000, lowOn: "2026-12-19" });
  });

  it("finds the lowest point before the next income", () => {
    const r = cashRunway({
      today: "2026-12-04",
      liquidMinor: 100_000,
      upcoming: [
        { dueOn: "2026-12-01", amountMinor: 20_000, direction: "out" }, // overdue: counts today
        { dueOn: "2026-12-10", amountMinor: 120_000, direction: "out" },
        { dueOn: "2026-12-15", amountMinor: 500_000, direction: "in" },
        { dueOn: "2026-12-20", amountMinor: 300_000, direction: "out" }, // after the salary: ignored
        { dueOn: "2026-12-08", amountMinor: 999_999, direction: "none" },
      ],
    });
    expect(r).toEqual({ untilOn: "2026-12-14", incomeOn: "2026-12-15", lowMinor: -40_000, lowOn: "2026-12-10" });
  });

  it("looks until the month's end when no income is expected", () => {
    const r = cashRunway({
      today: "2026-12-04",
      liquidMinor: 300_000,
      upcoming: [
        { dueOn: "2026-12-10", amountMinor: 50_000, direction: "out" },
        { dueOn: "2026-12-31", amountMinor: 50_000, direction: "out" },
        { dueOn: "2027-01-02", amountMinor: 500_000, direction: "out" },
      ],
    });
    expect(r).toEqual({ untilOn: "2026-12-31", incomeOn: null, lowMinor: 200_000, lowOn: "2026-12-31" });
  });

  it("is null when nothing is due before the income", () => {
    expect(
      cashRunway({
        today: "2026-12-04",
        liquidMinor: 10_000,
        upcoming: [
          { dueOn: "2026-12-05", amountMinor: 500_000, direction: "in" },
          { dueOn: "2026-12-06", amountMinor: 50_000, direction: "out" },
        ],
      }),
    ).toBeNull();
  });
});
