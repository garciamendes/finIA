import { describe, expect, it } from "vitest";
import { dueDayOf, firstDueOn, occurrenceDate, occurrencesUntil, type Schedule } from "./schedule";

const monthly: Schedule = { frequency: "monthly", intervalCount: 1, startOn: "2026-01-31", endOn: null };

describe("occurrenceDate", () => {
  it("keeps month-end rules on the last day without drifting", () => {
    expect([0, 1, 2, 3].map((n) => occurrenceDate(monthly, n))).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
      "2026-04-30",
    ]);
  });
  it("follows the last day of every month when the rule starts on one", () => {
    const fromNov30 = { ...monthly, startOn: "2026-11-30" };
    expect([0, 1, 2, 3, 4].map((n) => occurrenceDate(fromNov30, n))).toEqual([
      "2026-11-30",
      "2026-12-31",
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
    ]);
    expect(occurrenceDate({ ...monthly, startOn: "2027-02-28", intervalCount: 2 }, 1)).toBe("2027-04-30");
    // A day that is not the month's last keeps the plain day of the month.
    expect(occurrenceDate({ ...monthly, startOn: "2026-12-30" }, 1)).toBe("2027-01-30");
  });
  it("supports weekly, every-N and yearly rules", () => {
    expect(occurrenceDate({ ...monthly, frequency: "weekly", startOn: "2026-11-30" }, 2)).toBe("2026-12-14");
    expect(occurrenceDate({ ...monthly, intervalCount: 3, startOn: "2026-01-10" }, 2)).toBe("2026-07-10");
    expect(occurrenceDate({ ...monthly, frequency: "yearly", startOn: "2024-02-29" }, 1)).toBe("2025-02-28");
  });
});

describe("occurrencesUntil", () => {
  it("lists due dates up to a day and stops at the end date", () => {
    const rule: Schedule = { frequency: "monthly", intervalCount: 1, startOn: "2026-09-05", endOn: "2026-11-05" };
    expect(occurrencesUntil(rule, 1, "2026-12-31")).toEqual(["2026-10-05", "2026-11-05"]);
    expect(occurrencesUntil(rule, 0, "2026-09-30")).toEqual(["2026-09-05"]);
  });
  it("respects the limit", () => {
    expect(occurrencesUntil({ ...monthly, frequency: "weekly" }, 0, "2030-01-01", 3)).toHaveLength(3);
  });
});

describe("due days", () => {
  it("maps dates to a due day, days after the 28th become end of month", () => {
    expect(dueDayOf("2026-12-10")).toBe(10);
    expect(dueDayOf("2026-12-28")).toBe(28);
    expect(dueDayOf("2026-12-30")).toBe("end");
    expect(dueDayOf("2027-02-28")).toBe("end");
  });
  it("finds the first due date on or after a day", () => {
    expect(firstDueOn(10, "2026-12-02")).toBe("2026-12-10");
    expect(firstDueOn(1, "2026-12-02")).toBe("2027-01-01");
    expect(firstDueOn(2, "2026-12-02")).toBe("2026-12-02");
    expect(firstDueOn("end", "2026-12-02")).toBe("2026-12-31");
    // Feb 28 is a month end in 2027, so a "day 28" rule starts in March.
    expect(firstDueOn(28, "2027-02-10")).toBe("2027-03-28");
  });
});
