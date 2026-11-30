import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Invite tokens: 32 random bytes (256 bits) as base64url in the link; only the
 * SHA-256 hex digest is stored, so a database leak does not expose usable links.
 */
export const INVITE_TOKEN_BYTES = 32;
export const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const INVITE_TTL_DAYS = [1, 3, 7, 14, 30] as const;
export const DEFAULT_INVITE_TTL_DAYS = 7;

export function generateInviteToken(): { token: string; tokenHash: string } {
  const token = randomBytes(INVITE_TOKEN_BYTES).toString("base64url");
  return { token, tokenHash: hashInviteToken(token) };
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function isWellFormedToken(token: string): boolean {
  return INVITE_TOKEN_PATTERN.test(token);
}

export function tokenMatchesHash(token: string, tokenHash: string): boolean {
  const a = Buffer.from(hashInviteToken(token), "hex");
  const b = Buffer.from(tokenHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function inviteExpiry(days: number, now: Date = new Date()): Date {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

export type InviteState = "active" | "used" | "revoked" | "expired";

/** Owner-facing state of an invite (mirrors private.invite_status in SQL). */
export function inviteState(
  invite: { usedAt: Date | null; revokedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): InviteState {
  if (invite.revokedAt) return "revoked";
  if (invite.usedAt) return "used";
  if (invite.expiresAt.getTime() <= now.getTime()) return "expired";
  return "active";
}
