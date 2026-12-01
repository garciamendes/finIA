import { describe, expect, it } from "vitest";
import { base64UrlToBytes, crossedMilestones, DEFAULT_PREFERENCES, pickRecipients } from "./message";

describe("pickRecipients", () => {
  const devices = new Map([
    ["a", 1],
    ["b", 2],
    ["c", 1],
  ]);
  it("keeps users with a device who want the kind, minus the actor", () => {
    const prefs = new Map([["c", { ...DEFAULT_PREFERENCES, budgets: false }]]);
    expect(pickRecipients(["a", "b", "c", "d", "a"], "budgets", prefs, devices, "b")).toEqual(["a"]);
    expect(pickRecipients(["a", "b", "c"], "bills", prefs, devices)).toEqual(["a", "b", "c"]);
  });
});

describe("crossedMilestones", () => {
  it("reports 50% and 100% once crossed", () => {
    expect(crossedMilestones(10, 49)).toEqual([]);
    expect(crossedMilestones(40, 60)).toEqual([50]);
    expect(crossedMilestones(40, 100)).toEqual([50, 100]);
    expect(crossedMilestones(60, 99)).toEqual([]);
    expect(crossedMilestones(100, 100)).toEqual([]);
  });
});

describe("base64UrlToBytes", () => {
  it("decodes base64url without padding", () => {
    expect([...base64UrlToBytes("AQID_-8")]).toEqual([1, 2, 3, 255, 239]);
  });
});
