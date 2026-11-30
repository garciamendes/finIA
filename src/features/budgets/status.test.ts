import { describe, expect, it } from "vitest";
import { budgetLevel, budgetPercent, crossedThreshold } from "./status";

describe("budget status", () => {
  it("warns at 80% and flags 100%", () => {
    expect(budgetLevel(7999, 10000)).toBe("ok");
    expect(budgetLevel(8000, 10000)).toBe("warning");
    expect(budgetLevel(10000, 10000)).toBe("over");
    expect(budgetLevel(0, 0)).toBe("ok");
  });
  it("reports the percent used", () => {
    expect(budgetPercent(5050, 10000)).toBe(50);
    expect(budgetPercent(1, 0)).toBe(999);
  });
  it("detects the threshold an entry crossed", () => {
    expect(crossedThreshold(7000, 8500, 10000)).toBe(80);
    expect(crossedThreshold(7000, 12000, 10000)).toBe(100);
    expect(crossedThreshold(8500, 9000, 10000)).toBeNull();
    expect(crossedThreshold(9000, 10000, 10000)).toBe(100);
  });
});
