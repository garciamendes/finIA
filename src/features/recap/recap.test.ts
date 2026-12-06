import { describe, expect, it } from "vitest";
import {
  buildRecap,
  defaultRecapYear,
  persona,
  recapBannerYear,
  recapRange,
  yearBefore,
  type RecapInput,
} from "./recap";

const base: RecapInput = {
  year: 2026,
  today: "2026-12-06",
  days: [],
  categories: [],
  previousExpenseMinor: null,
  biggestExpense: null,
  entries: 0,
  loggedDays: [],
  challengesWon: 0,
  goalsDone: [],
  achievements: [],
};

describe("recap years", () => {
  it("offers the year that just ended during January only", () => {
    expect(defaultRecapYear("2027-01-15")).toBe(2026);
    expect(defaultRecapYear("2027-02-01")).toBe(2027);
    expect(defaultRecapYear("2026-12-06")).toBe(2026);
  });
  it("shows the home invite in December and January", () => {
    expect(recapBannerYear("2026-12-01")).toBe(2026);
    expect(recapBannerYear("2027-01-31")).toBe(2026);
    expect(recapBannerYear("2026-11-30")).toBeNull();
  });
  it("cuts a running year at today", () => {
    expect(recapRange(2026, "2026-12-06")).toEqual({ from: "2026-01-01", to: "2026-12-06", running: true });
    expect(recapRange(2025, "2026-12-06")).toEqual({ from: "2025-01-01", to: "2025-12-31", running: false });
  });
  it("moves Feb 29 to Feb 28 a year back", () => {
    expect(yearBefore("2028-02-29")).toBe("2027-02-28");
    expect(yearBefore("2026-12-06")).toBe("2025-12-06");
  });
});

describe("buildRecap", () => {
  it("has no data without entries", () => {
    const r = buildRecap(base);
    expect(r.hasData).toBe(false);
    expect(r.savingsRate).toBeNull();
    expect(r.months).toHaveLength(12);
  });

  it("sums the year, ignores days outside it and finds the best and priciest months", () => {
    const r = buildRecap({
      ...base,
      days: [
        { day: "2025-12-31", incomeMinor: 999_00, expenseMinor: 999_00 },
        { day: "2026-03-01", incomeMinor: 5000_00, expenseMinor: 1000_00 },
        { day: "2026-03-10", incomeMinor: 0, expenseMinor: 500_00 },
        { day: "2026-07-05", incomeMinor: 5000_00, expenseMinor: 4000_00 },
        { day: "2026-12-05", incomeMinor: 8000_00, expenseMinor: 0 }, // running month: not the best yet
        { day: "2026-12-07", incomeMinor: 0, expenseMinor: 300_00 }, // scheduled, after today
      ],
    });
    expect(r.incomeMinor).toBe(18000_00);
    expect(r.expenseMinor).toBe(5500_00);
    expect(r.savedMinor).toBe(12500_00);
    expect(r.savingsRate).toBe(69);
    expect(r.bestMonth).toEqual({ month: "2026-03-01", netMinor: 3500_00 });
    expect(r.priciestMonth).toEqual({ month: "2026-07-01", expenseMinor: 4000_00 });
    expect(r.biggestDay).toEqual({ day: "2026-07-05", expenseMinor: 4000_00 });
    // Mar 1 to Dec 6 is 281 days, three of them with spending.
    expect(r.trackedDays).toBe(281);
    expect(r.noSpendDays).toBe(278);
  });

  it("ranks categories with their share and keeps five", () => {
    const cat = (id: string, spentMinor: number) => ({ id, name: id, icon: "tag", color: "slate", spentMinor });
    const r = buildRecap({
      ...base,
      categories: [
        cat("a", 100),
        cat("b", 400),
        cat("c", 200),
        cat("d", 100),
        cat("e", 100),
        cat("f", 100),
        cat("z", 0),
      ],
    });
    expect(r.topCategories.map((c) => c.id)).toEqual(["b", "c", "a", "d", "e"]);
    expect(r.topCategories[0]?.share).toBe(40);
  });

  it("compares spending with the same period a year before", () => {
    const days = [{ day: "2026-05-01", incomeMinor: 0, expenseMinor: 900_00 }];
    expect(buildRecap({ ...base, days, previousExpenseMinor: 1000_00 }).expenseChange).toBe(-10);
    expect(buildRecap({ ...base, days, previousExpenseMinor: 600_00 }).expenseChange).toBe(50);
    expect(buildRecap({ ...base, days, previousExpenseMinor: null }).expenseChange).toBeNull();
  });

  it("counts the best logging streak inside the year only", () => {
    const r = buildRecap({
      ...base,
      year: 2025,
      loggedDays: ["2025-06-01", "2025-06-02", "2025-06-03", "2025-12-31", "2026-01-01", "2026-01-02"],
    });
    expect(r.bestStreak).toBe(3);
  });
});

describe("persona", () => {
  it("reads a short history as a start, then by how much was kept", () => {
    expect(persona({ trackedDays: 30, savingsRate: 50, savedMinor: 1 })).toBe("starter");
    expect(persona({ trackedDays: 200, savingsRate: 25, savedMinor: 1 })).toBe("saver");
    expect(persona({ trackedDays: 200, savingsRate: 5, savedMinor: 1 })).toBe("steady");
    expect(persona({ trackedDays: 200, savingsRate: -10, savedMinor: -1 })).toBe("comeback");
  });
});
