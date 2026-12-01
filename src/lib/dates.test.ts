import { describe, expect, it } from "vitest";
import { addDays, todayIn } from "./dates";

describe("dates", () => {
  it("uses the household time zone for 'today'", () => {
    const lateUtc = new Date("2026-12-01T01:30:00Z");
    expect(todayIn("America/Sao_Paulo", lateUtc)).toBe("2026-11-30");
    expect(todayIn("Europe/Lisbon", lateUtc)).toBe("2026-12-01");
  });

  it("adds calendar days across month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("month helpers", () => {
  it("adds months with clamping", async () => {
    const { addMonths, monthEnd, monthStart, daysInMonth } = await import("./dates");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2024-01-31", 1)).toBe("2024-02-29");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15");
    expect(monthStart("2026-11-30")).toBe("2026-11-01");
    expect(monthEnd("2026-02-10")).toBe("2026-02-28");
    expect(daysInMonth(2028, 2)).toBe(29);
  });
});
