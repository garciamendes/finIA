import { describe, expect, it } from "vitest";
import {
  generateInviteToken,
  hashInviteToken,
  inviteExpiry,
  inviteState,
  isWellFormedToken,
  tokenMatchesHash,
} from "./invite-token";

describe("invite token lifecycle", () => {
  it("generates 256-bit base64url tokens and stores only a SHA-256 hex hash", () => {
    const { token, tokenHash } = generateInviteToken();
    expect(isWellFormedToken(token)).toBe(true);
    expect(tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenHash).not.toContain(token);
    expect(hashInviteToken(token)).toBe(tokenHash);
  });

  it("never repeats tokens", () => {
    const tokens = new Set(Array.from({ length: 200 }, () => generateInviteToken().token));
    expect(tokens.size).toBe(200);
  });

  it("matches tokens to hashes in constant time", () => {
    const { token, tokenHash } = generateInviteToken();
    expect(tokenMatchesHash(token, tokenHash)).toBe(true);
    expect(tokenMatchesHash(generateInviteToken().token, tokenHash)).toBe(false);
    expect(tokenMatchesHash(token, "abc")).toBe(false);
  });

  it("rejects malformed tokens", () => {
    expect(isWellFormedToken("short")).toBe(false);
    expect(isWellFormedToken("a".repeat(42) + "/")).toBe(false);
    expect(isWellFormedToken("a".repeat(44))).toBe(false);
  });

  it("computes expiry from days", () => {
    expect(inviteExpiry(7, new Date("2026-01-01T00:00:00Z")).toISOString()).toBe("2026-01-08T00:00:00.000Z");
  });

  it("derives state with revoked > used > expired > active precedence", () => {
    const now = new Date("2026-01-10T00:00:00Z");
    const future = new Date("2026-01-11T00:00:00Z");
    const past = new Date("2026-01-09T00:00:00Z");
    expect(inviteState({ usedAt: null, revokedAt: null, expiresAt: future }, now)).toBe("active");
    expect(inviteState({ usedAt: null, revokedAt: null, expiresAt: now }, now)).toBe("expired");
    expect(inviteState({ usedAt: past, revokedAt: null, expiresAt: past }, now)).toBe("used");
    expect(inviteState({ usedAt: null, revokedAt: past, expiresAt: future }, now)).toBe("revoked");
  });
});
