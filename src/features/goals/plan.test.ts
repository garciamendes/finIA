import { describe, expect, it } from "vitest";
import { goalProgress, goalStatus, monthsUntil, suggestedMonthly } from "./plan";

describe("goal plan", () => {
  it("counts months until the target date", () => {
    expect(monthsUntil("2026-03-15", "2026-06-15")).toBe(3);
    expect(monthsUntil("2026-03-15", "2026-06-16")).toBe(4);
    expect(monthsUntil("2026-03-15", "2026-03-01")).toBe(1);
  });
  it("suggests a monthly amount", () => {
    expect(
      suggestedMonthly({ today: "2026-03-15", targetMinor: 100_000, savedMinor: 10_000, targetDate: "2026-06-15" }),
    ).toBe(30_000);
    expect(suggestedMonthly({ today: "2026-03-15", targetMinor: 100, savedMinor: 0, targetDate: "2026-06-15" })).toBe(
      34,
    );
    expect(suggestedMonthly({ today: "2026-03-15", targetMinor: 100, savedMinor: 0, targetDate: null })).toBeNull();
    expect(
      suggestedMonthly({ today: "2026-03-15", targetMinor: 100, savedMinor: 100, targetDate: "2026-06-15" }),
    ).toBeNull();
  });
  it("computes progress and status", () => {
    expect(goalProgress(2500, 10000)).toBe(25);
    expect(goalProgress(20000, 10000)).toBe(100);
    const base = {
      today: "2026-03-15",
      savedMinor: 10,
      targetMinor: 100,
      targetDate: "2026-06-01",
      paused: false,
      archived: false,
    };
    expect(goalStatus(base)).toBe("active");
    expect(goalStatus({ ...base, paused: true })).toBe("paused");
    expect(goalStatus({ ...base, savedMinor: 100, paused: true })).toBe("completed");
    expect(goalStatus({ ...base, targetDate: "2026-03-01" })).toBe("overdue");
    expect(goalStatus({ ...base, archived: true })).toBe("archived");
  });
});
