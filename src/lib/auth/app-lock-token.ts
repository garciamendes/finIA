import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { HEARTBEAT_SECONDS, isLockTimeout, type LockTimeout } from "./app-lock-config";

/**
 * App lock (ADR-050): Face ID / Touch ID in front of an existing session on one
 * device. Everything lives in signed httpOnly cookies, so there is no table and
 * no migration: the lock belongs to the device, not to the account.
 *
 * - `lock`: this device has the app lock on. Holds the WebAuthn credential
 *   (id + public key) created here and the inactivity timeout.
 * - `unlock`: the session was unlocked with that credential. Bound to the
 *   Supabase session id and short-lived; the app shell keeps it fresh while the
 *   app is open and visible.
 * - `challenge`: the WebAuthn challenge of a ceremony in progress.
 *
 * This file is pure (no Next.js imports) so the rules are unit-tested.
 */

/** Extra seconds on top of the timeout before the server forgets an unlock (two missed heartbeats). */
export const UNLOCK_GRACE_SECONDS = HEARTBEAT_SECONDS * 2;
export const CHALLENGE_TTL_SECONDS = 5 * 60;

export type LockPayload = {
  v: 1;
  /** User id. */
  u: string;
  /** Credential id (base64url). */
  c: string;
  /** COSE public key (base64url). */
  k: string;
  /** Inactivity timeout in minutes. */
  t: LockTimeout;
};

export type UnlockPayload = {
  /** User id. */
  u: string;
  /** Supabase session id. */
  s: string;
  /** Credential id it was unlocked with. */
  c: string;
  /** Expiry, UNIX seconds. */
  e: number;
};

export type ChallengePayload = {
  u: string;
  /** "register" while turning the lock on, "unlock" while unlocking. */
  p: "register" | "unlock";
  ch: string;
  e: number;
};

/** Derives the signing key. Different `info` keeps it apart from any other use of the secret. */
export function deriveKey(secret: string): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, "byemoney", "app-lock-v1", 32));
}

function mac(key: Buffer, body: string) {
  return createHmac("sha256", key).update(body).digest("base64url");
}

export function sign(key: Buffer, payload: object): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${mac(key, body)}`;
}

export function verify<T>(key: Buffer, token: string | undefined | null): T | null {
  if (!token) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(mac(key, body));
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function unlockTtlSeconds(timeout: LockTimeout): number {
  return timeout * 60 + UNLOCK_GRACE_SECONDS;
}

export type LockState =
  /** No lock on this device for this user. */
  | { status: "off" }
  /** Lock on and the session is unlocked. */
  | { status: "unlocked"; lock: LockPayload }
  /** Lock on and the session must be unlocked first. `lock` is null when the cookie could not be read. */
  | { status: "locked"; lock: LockPayload | null };

/**
 * The rule. A lock cookie for another user is ignored (someone else signed in
 * on this device). A lock cookie that fails its signature counts as locked with
 * no usable credential, so the only way on is signing in again.
 */
export function lockState(input: {
  key: Buffer;
  userId: string;
  sessionId: string | null;
  lockCookie: string | undefined;
  unlockCookie: string | undefined;
  nowSeconds: number;
}): LockState {
  if (!input.lockCookie) return { status: "off" };
  const lock = verify<LockPayload>(input.key, input.lockCookie);
  if (!lock || lock.v !== 1 || !isLockTimeout(lock.t)) return { status: "locked", lock: null };
  if (lock.u !== input.userId) return { status: "off" };
  const unlock = verify<UnlockPayload>(input.key, input.unlockCookie);
  const unlocked =
    !!unlock &&
    !!input.sessionId &&
    unlock.u === input.userId &&
    unlock.s === input.sessionId &&
    unlock.c === lock.c &&
    unlock.e > input.nowSeconds;
  return unlocked ? { status: "unlocked", lock } : { status: "locked", lock };
}
