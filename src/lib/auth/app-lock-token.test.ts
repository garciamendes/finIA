import { describe, expect, it } from "vitest";
import {
  deriveKey,
  lockState,
  sign,
  unlockTtlSeconds,
  verify,
  type LockPayload,
  type UnlockPayload,
} from "./app-lock-token";

const key = deriveKey("test-secret-that-is-long-enough-123456");
const otherKey = deriveKey("another-secret-that-is-long-enough-xyz");
const now = 1_800_000_000;
const lock: LockPayload = { v: 1, u: "user-1", c: "cred-1", k: "pk", t: 1 };
const unlock: UnlockPayload = { u: "user-1", s: "sess-1", c: "cred-1", e: now + 60 };

function state(over: Partial<Parameters<typeof lockState>[0]> = {}) {
  return lockState({
    key,
    userId: "user-1",
    sessionId: "sess-1",
    lockCookie: sign(key, lock),
    unlockCookie: sign(key, unlock),
    nowSeconds: now,
    ...over,
  });
}

describe("app lock tokens", () => {
  it("round-trips a signed payload", () => {
    expect(verify(key, sign(key, lock))).toEqual(lock);
  });

  it("rejects a tampered payload, a wrong key and garbage", () => {
    const token = sign(key, lock);
    const [, mac] = token.split(".");
    const forged = `${Buffer.from(JSON.stringify({ ...lock, u: "user-2" })).toString("base64url")}.${mac}`;
    expect(verify(key, forged)).toBeNull();
    expect(verify(otherKey, token)).toBeNull();
    expect(verify(key, "nope")).toBeNull();
    expect(verify(key, undefined)).toBeNull();
  });

  it("gives the unlock the timeout plus a grace for missed heartbeats", () => {
    expect(unlockTtlSeconds(0)).toBe(60);
    expect(unlockTtlSeconds(5)).toBe(360);
  });
});

describe("lockState", () => {
  it("is off without a lock cookie", () => {
    expect(state({ lockCookie: undefined }).status).toBe("off");
  });

  it("ignores another user's lock on this device", () => {
    expect(state({ userId: "user-2" }).status).toBe("off");
  });

  it("is unlocked with a fresh unlock for this session and credential", () => {
    expect(state()).toEqual({ status: "unlocked", lock });
  });

  it("locks when the unlock is missing, expired, for another session or another credential", () => {
    expect(state({ unlockCookie: undefined }).status).toBe("locked");
    expect(state({ nowSeconds: now + 60 }).status).toBe("locked");
    expect(state({ sessionId: "sess-2" }).status).toBe("locked");
    expect(state({ sessionId: null }).status).toBe("locked");
    expect(state({ unlockCookie: sign(key, { ...unlock, c: "cred-old" }) }).status).toBe("locked");
    expect(state({ unlockCookie: sign(otherKey, unlock) }).status).toBe("locked");
  });

  it("locks with no usable credential when the lock cookie fails its signature", () => {
    expect(state({ lockCookie: sign(otherKey, lock) })).toEqual({ status: "locked", lock: null });
    expect(state({ lockCookie: sign(key, { ...lock, t: 7 }) })).toEqual({ status: "locked", lock: null });
  });
});
