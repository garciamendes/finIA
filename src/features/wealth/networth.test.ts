import { describe, expect, it } from "vitest";
import {
  historyDays,
  investmentPerformance,
  netWorthSeries,
  signedPercent,
  valueOn,
  type InvestmentEntryLite,
} from "./networth";

const entry = (over: Partial<InvestmentEntryLite>): InvestmentEntryLite => ({
  investmentId: "i1",
  enteredOn: "2026-01-10",
  createdAt: "2026-01-10T12:00:00Z",
  valueMinor: 0,
  contributedMinor: 0,
  ...over,
});

describe("historyDays", () => {
  it("samples the end of each previous month, then today", () => {
    expect(historyDays("2026-03-15", 4)).toEqual(["2025-12-31", "2026-01-31", "2026-02-28", "2026-03-15"]);
  });

  it("is just today for one month", () => {
    expect(historyDays("2026-03-15", 1)).toEqual(["2026-03-15"]);
  });
});

describe("valueOn", () => {
  const entries = [
    entry({ enteredOn: "2026-01-10", valueMinor: 1_000 }),
    entry({ enteredOn: "2026-02-10", createdAt: "2026-02-10T09:00:00Z", valueMinor: 1_100 }),
    entry({ enteredOn: "2026-02-10", createdAt: "2026-02-10T18:00:00Z", valueMinor: 1_150 }),
  ];

  it("is 0 before the first update", () => {
    expect(valueOn(entries, "2026-01-09")).toBe(0);
  });

  it("uses the latest update on or before the day, the newest one when two share a day", () => {
    expect(valueOn(entries, "2026-01-31")).toBe(1_000);
    expect(valueOn(entries, "2026-02-10")).toBe(1_150);
  });
});

describe("netWorthSeries", () => {
  it("adds accounts above zero and investments, minus accounts below zero", () => {
    const series = netWorthSeries(
      ["2026-01-31", "2026-02-28"],
      [
        { day: "2026-01-31", accountId: "a", balanceMinor: 5_000 },
        { day: "2026-01-31", accountId: "card", balanceMinor: -1_200 },
        { day: "2026-02-28", accountId: "a", balanceMinor: 6_000 },
        { day: "2026-02-28", accountId: "card", balanceMinor: 300 },
      ],
      [
        entry({ investmentId: "i1", enteredOn: "2026-01-05", valueMinor: 10_000 }),
        entry({ investmentId: "i2", enteredOn: "2026-02-01", valueMinor: 2_000 }),
      ],
      null,
    );
    expect(series).toEqual([
      { day: "2026-01-31", accountsMinor: 5_000, investmentsMinor: 10_000, debtsMinor: 1_200, netMinor: 13_800 },
      { day: "2026-02-28", accountsMinor: 6_300, investmentsMinor: 12_000, debtsMinor: 0, netMinor: 18_300 },
    ]);
  });

  it("drops days before tracking started but always keeps today", () => {
    const days = ["2025-11-30", "2025-12-31", "2026-01-15"];
    expect(netWorthSeries(days, [], [], "2025-12-03").map((p) => p.day)).toEqual(["2025-12-31", "2026-01-15"]);
    expect(netWorthSeries(days, [], [], "2026-01-10").map((p) => p.day)).toEqual(["2026-01-15"]);
  });
});

describe("investmentPerformance", () => {
  it("compares the latest value with the money put in", () => {
    const perf = investmentPerformance([
      entry({ enteredOn: "2026-01-10", valueMinor: 100_000, contributedMinor: 100_000 }),
      entry({ enteredOn: "2026-02-10", valueMinor: 151_000, contributedMinor: 50_000 }),
      entry({ enteredOn: "2026-03-10", valueMinor: 130_000, contributedMinor: -20_000 }),
    ]);
    expect(perf).toEqual({
      valueMinor: 130_000,
      investedMinor: 130_000,
      gainMinor: 0,
      gainPercent: 0,
      lastUpdatedOn: "2026-03-10",
    });
  });

  it("rounds the gain to one decimal and has no percent without money in", () => {
    expect(investmentPerformance([entry({ valueMinor: 10_333, contributedMinor: 10_000 })]).gainPercent).toBe(3.3);
    expect(investmentPerformance([entry({ valueMinor: 500 })]).gainPercent).toBeNull();
    expect(investmentPerformance([]).lastUpdatedOn).toBeNull();
  });
});

describe("signedPercent", () => {
  it("uses the locale's decimal separator and a sign", () => {
    expect(signedPercent(7.4, "pt-BR")).toBe("+7,4%");
    expect(signedPercent(-2.5, "en")).toBe("−2.5%");
    expect(signedPercent(0, "en")).toBe("0%");
  });
});
