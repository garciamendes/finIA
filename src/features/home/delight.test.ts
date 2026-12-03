import { describe, expect, it } from "vitest";
import { CHEERS, dayPart, monthMood, pickCheer } from "./delight";

describe("dayPart", () => {
  const at = (iso: string) => dayPart("America/Sao_Paulo", new Date(iso));

  it("uses the household time zone, not UTC", () => {
    // 10:00 UTC is 07:00 in São Paulo.
    expect(at("2026-12-03T10:00:00Z")).toBe("morning");
    // 02:00 UTC is 23:00 of the day before in São Paulo.
    expect(at("2026-12-03T02:00:00Z")).toBe("evening");
  });

  it("splits the day at 5, 12 and 18 hours", () => {
    expect(at("2026-12-03T07:59:00Z")).toBe("evening"); // 04:59
    expect(at("2026-12-03T08:00:00Z")).toBe("morning"); // 05:00
    expect(at("2026-12-03T15:00:00Z")).toBe("afternoon"); // 12:00
    expect(at("2026-12-03T20:59:00Z")).toBe("afternoon"); // 17:59
    expect(at("2026-12-03T21:00:00Z")).toBe("evening"); // 18:00
  });
});

describe("monthMood", () => {
  const base = { spentMinor: 10_000, toPayMinor: 5_000, toReceiveMinor: 0, leftMinor: 20_000 };

  it("is tight when the month ends short", () => {
    expect(monthMood({ ...base, leftMinor: -1 })).toBe("tight");
  });
  it("is fresh before anything is spent or due", () => {
    expect(monthMood({ ...base, spentMinor: 0, toPayMinor: 0 })).toBe("fresh");
  });
  it("is allPaid when nothing is left to pay", () => {
    expect(monthMood({ ...base, toPayMinor: 0 })).toBe("allPaid");
  });
  it("is onTrack otherwise", () => {
    expect(monthMood(base)).toBe("onTrack");
  });
});

describe("pickCheer", () => {
  it("picks from the list for the entry type, even at the edges of random()", () => {
    expect(pickCheer("expense", () => 0)).toBe(CHEERS.expense[0]);
    expect(pickCheer("expense", () => 0.9999)).toBe(CHEERS.expense.at(-1));
    expect(pickCheer("income", () => 1)).toBe(CHEERS.income.at(-1));
    expect(pickCheer("transfer", () => 0.5)).toBe("moved");
  });
});
