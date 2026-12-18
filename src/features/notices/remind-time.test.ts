import { describe, expect, it } from "vitest";
import { customDefaults, localInputValue, nextQuarterHour } from "./remind-time";

describe("reminder time helpers", () => {
  it("reads a moment on the household clock", () => {
    expect(localInputValue(new Date("2026-12-07T16:50:00Z"), "America/Sao_Paulo")).toBe("2026-12-07T13:50");
    expect(localInputValue(new Date("2026-12-08T02:10:00Z"), "America/Sao_Paulo")).toBe("2026-12-07T23:10");
  });

  it("rounds up to the next quarter hour", () => {
    expect(nextQuarterHour(new Date("2026-12-07T16:50:00Z"), 15).toISOString()).toBe("2026-12-07T17:15:00.000Z");
    expect(nextQuarterHour(new Date("2026-12-07T16:45:00Z"), 15).toISOString()).toBe("2026-12-07T17:00:00.000Z");
  });

  it("suggests about an hour ahead and never less than 15 minutes", () => {
    expect(customDefaults(new Date("2026-12-07T16:50:00Z"), "America/Sao_Paulo")).toEqual({
      min: "2026-12-07T14:15",
      suggested: "2026-12-07T15:00",
    });
  });
});
