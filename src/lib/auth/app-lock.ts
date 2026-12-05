import "server-only";
import { cookies, headers } from "next/headers";
import { serverEnv } from "@/lib/env.server";
import {
  CHALLENGE_TTL_SECONDS,
  deriveKey,
  lockState,
  sign,
  unlockTtlSeconds,
  verify,
  type ChallengePayload,
  type LockPayload,
  type LockState,
  type UnlockPayload,
} from "./app-lock-token";

/** Cookie plumbing for the app lock (ADR-050). Rules live in `app-lock-token.ts`. */

export const LOCK_COOKIE = "bm_lock";
export const UNLOCK_COOKIE = "bm_unlock";
export const CHALLENGE_COOKIE = "bm_lock_challenge";
/** Browsers cap cookie lifetime at 400 days. */
const LOCK_MAX_AGE = 400 * 24 * 60 * 60;

let cachedKey: Buffer | undefined;

/**
 * Signing key. `APP_LOCK_SECRET` when set; otherwise derived from server-only
 * secrets that every deployment already has, so turning the feature on needs no
 * new environment variable. Rotating the secret locks devices that had the app
 * lock on; they get back in by signing in again.
 */
export function appLockKey(): Buffer {
  if (cachedKey) return cachedKey;
  const env = serverEnv();
  const secret = env.APP_LOCK_SECRET ?? env.SUPABASE_SECRET_KEY ?? env.DATABASE_URL;
  cachedKey = deriveKey(secret);
  return cachedKey;
}

export function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export async function readLockState(userId: string, sessionId: string | null): Promise<LockState> {
  const jar = await cookies();
  return lockState({
    key: appLockKey(),
    userId,
    sessionId,
    lockCookie: jar.get(LOCK_COOKIE)?.value,
    unlockCookie: jar.get(UNLOCK_COOKIE)?.value,
    nowSeconds: nowSeconds(),
  });
}

export async function writeLock(lock: LockPayload) {
  (await cookies()).set(LOCK_COOKIE, sign(appLockKey(), lock), cookieOptions(LOCK_MAX_AGE));
}

export async function writeUnlock(lock: LockPayload, sessionId: string) {
  const ttl = unlockTtlSeconds(lock.t);
  const payload: UnlockPayload = { u: lock.u, s: sessionId, c: lock.c, e: nowSeconds() + ttl };
  (await cookies()).set(UNLOCK_COOKIE, sign(appLockKey(), payload), cookieOptions(ttl));
}

export async function clearUnlock() {
  (await cookies()).delete(UNLOCK_COOKIE);
}

/** Turns the lock off on this device. */
export async function clearAppLock() {
  const jar = await cookies();
  jar.delete(LOCK_COOKIE);
  jar.delete(UNLOCK_COOKIE);
  jar.delete(CHALLENGE_COOKIE);
}

export async function writeChallenge(userId: string, purpose: ChallengePayload["p"], challenge: string) {
  const payload: ChallengePayload = { u: userId, p: purpose, ch: challenge, e: nowSeconds() + CHALLENGE_TTL_SECONDS };
  (await cookies()).set(CHALLENGE_COOKIE, sign(appLockKey(), payload), cookieOptions(CHALLENGE_TTL_SECONDS));
}

/** Reads and spends the pending challenge (one use). */
export async function takeChallenge(userId: string, purpose: ChallengePayload["p"]): Promise<string | null> {
  const jar = await cookies();
  const payload = verify<ChallengePayload>(appLockKey(), jar.get(CHALLENGE_COOKIE)?.value);
  jar.delete(CHALLENGE_COOKIE);
  if (!payload || payload.u !== userId || payload.p !== purpose || payload.e <= nowSeconds()) return null;
  return payload.ch;
}

/** WebAuthn relying party for the current request: the app's own host. */
export async function relyingParty(): Promise<{ rpID: string; origin: string }> {
  const h = await headers();
  const host = (h.get("x-forwarded-host") ?? h.get("host") ?? "localhost").split(",")[0]!.trim();
  const hostname = host.replace(/:\d+$/, "");
  const local = hostname === "localhost" || hostname === "127.0.0.1";
  const proto = (h.get("x-forwarded-proto") ?? (local ? "http" : "https")).split(",")[0]!.trim();
  return { rpID: hostname, origin: `${proto}://${host}` };
}
