import { describe, expect, it } from "vitest";
import { billContributions, contributionStatus, householdWallet } from "./wallet";

describe("householdWallet", () => {
  it("adds personal accounts per member and keeps shared accounts apart", () => {
    const wallet = householdWallet(
      [
        { ownership: "personal", ownerUserId: "ana", balanceMinor: 10_000, archived: false },
        { ownership: "personal", ownerUserId: "ana", balanceMinor: -2_000, archived: false },
        { ownership: "personal", ownerUserId: "bruno", balanceMinor: 5_000, archived: false },
        { ownership: "shared", ownerUserId: null, balanceMinor: 30_000, archived: false },
        { ownership: "shared", ownerUserId: null, balanceMinor: 99_999, archived: true },
      ],
      ["ana", "bruno", "carla"],
    );
    expect(wallet.totalMinor).toBe(43_000);
    expect(wallet.buckets).toEqual([
      { kind: "member", userId: "ana", balanceMinor: 8_000 },
      { kind: "member", userId: "bruno", balanceMinor: 5_000 },
      { kind: "member", userId: "carla", balanceMinor: 0 },
      { kind: "shared", balanceMinor: 30_000 },
    ]);
  });

  it("counts a personal account of someone who left as shared", () => {
    const wallet = householdWallet(
      [{ ownership: "personal", ownerUserId: "gone", balanceMinor: 1_000, archived: false }],
      ["ana"],
    );
    expect(wallet.buckets).toEqual([
      { kind: "member", userId: "ana", balanceMinor: 0 },
      { kind: "shared", balanceMinor: 1_000 },
    ]);
  });
});

describe("billContributions", () => {
  it("splits unsplit bills equally and compares with who paid", () => {
    const result = billContributions(
      [
        { paidBy: "ana", amountMinor: 10_001, shares: [] },
        { paidBy: "bruno", amountMinor: 3_000, shares: [] },
      ],
      [],
      ["ana", "bruno"],
    );
    expect(result.totalMinor).toBe(13_001);
    expect(result.members).toEqual([
      { userId: "ana", paidMinor: 10_001, shareMinor: 6_501, netMinor: 3_500 },
      { userId: "bruno", paidMinor: 3_000, shareMinor: 6_500, netMinor: -3_500 },
    ]);
    expect(result.members.map(contributionStatus)).toEqual(["ahead", "behind"]);
  });

  it("uses the split shares when an expense was split", () => {
    const result = billContributions(
      [
        {
          paidBy: "ana",
          amountMinor: 9_000,
          shares: [
            { userId: "ana", shareMinor: 3_000 },
            { userId: "bruno", shareMinor: 6_000 },
          ],
        },
      ],
      [],
      ["ana", "bruno", "carla"],
    );
    expect(result.members).toEqual([
      { userId: "ana", paidMinor: 9_000, shareMinor: 3_000, netMinor: 6_000 },
      { userId: "bruno", paidMinor: 0, shareMinor: 6_000, netMinor: -6_000 },
      { userId: "carla", paidMinor: 0, shareMinor: 0, netMinor: 0 },
    ]);
  });

  it("counts settle-ups as payments, so paying back makes a member even", () => {
    const result = billContributions(
      [{ paidBy: "ana", amountMinor: 10_000, shares: [] }],
      [{ fromUserId: "bruno", toUserId: "ana", amountMinor: 5_000 }],
      ["ana", "bruno"],
    );
    expect(result.members.map((m) => [m.userId, m.netMinor, contributionStatus(m)])).toEqual([
      ["ana", 0, "even"],
      ["bruno", 0, "even"],
    ]);
  });

  it("shows a viewer only when they took part", () => {
    const result = billContributions(
      [
        {
          paidBy: "ana",
          amountMinor: 2_000,
          shares: [
            { userId: "ana", shareMinor: 1_000 },
            { userId: "kid", shareMinor: 1_000 },
          ],
        },
      ],
      [],
      ["ana"],
    );
    expect(result.members.map((m) => m.userId)).toEqual(["ana", "kid"]);
  });
});
