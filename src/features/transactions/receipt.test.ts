import { describe, expect, it } from "vitest";
import { defaultReceivedOn, receiptPushStage, snoozeKey } from "./receipt";

describe("defaultReceivedOn", () => {
  it("suggests the expected day once it has come", () => {
    expect(defaultReceivedOn({ occurredOn: "2026-12-05" }, "2026-12-07")).toBe("2026-12-05");
    expect(defaultReceivedOn({ occurredOn: "2026-12-07" }, "2026-12-07")).toBe("2026-12-07");
  });
  it("suggests today when it came early", () => {
    expect(defaultReceivedOn({ occurredOn: "2026-12-20" }, "2026-12-07")).toBe("2026-12-07");
  });
});

describe("receiptPushStage", () => {
  it("asks nothing before the day", () => {
    expect(receiptPushStage("2026-12-08", "2026-12-07", "2026-12-11")).toBeNull();
  });
  it("asks on the day and the days after", () => {
    expect(receiptPushStage("2026-12-07", "2026-12-07", "2026-12-10")).toBe("due");
    expect(receiptPushStage("2026-12-07", "2026-12-09", "2026-12-10")).toBe("due");
  });
  it("reminds once the reminder day comes", () => {
    expect(receiptPushStage("2026-12-07", "2026-12-10", "2026-12-10")).toBe("reminder");
    expect(receiptPushStage("2026-11-01", "2026-12-10", "2026-11-04")).toBe("reminder");
  });
});

it("snoozes per entry and day", () => {
  expect(snoozeKey("a", "2026-12-07")).not.toBe(snoozeKey("a", "2026-12-08"));
});
