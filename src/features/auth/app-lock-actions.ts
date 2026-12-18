"use server";

import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  type PublicKeyCredentialCreationOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import {
  clearAppLock,
  forgetLockedSession,
  readLockState,
  rememberLockedSession,
  relyingParty,
  takeChallenge,
  writeChallenge,
  writeLock,
  writeUnlock,
} from "@/lib/auth/app-lock";
import { DEFAULT_LOCK_TIMEOUT, LOCK_TIMEOUTS } from "@/lib/auth/app-lock-config";
import type { LockPayload } from "@/lib/auth/app-lock-token";
import { getSessionState, sessionIdOf } from "@/lib/auth/session";
import { logEvent } from "@/lib/audit/log";
import { credentialJsonSchema } from "./schemas";

/**
 * App lock (ADR-050): Face ID / Touch ID in front of the session on this
 * device. Only a fully signed-in, unlocked session can turn it on, change it
 * or turn it off. Unlocking goes through route handlers instead
 * (`src/app/api/app-lock/`): a Server Action that sets cookies re-renders the
 * page, which would swap a locked page for /unlock and lose what was on it.
 */

const timeoutSchema = z.object({ timeout: z.union(LOCK_TIMEOUTS.map((t) => z.literal(t))) });
const enableSchema = z.object({ credential: credentialJsonSchema, timeout: timeoutSchema.shape.timeout.optional() });

function toBase64Url(bytes: Uint8Array) {
  return Buffer.from(bytes).toString("base64url");
}

/** Step 1 of turning the lock on: a platform-only WebAuthn registration that requires Face ID / Touch ID. */
export async function getAppLockSetupOptions(): Promise<ActionResult<PublicKeyCredentialCreationOptionsJSON>> {
  const state = await getSessionState();
  if (state.status !== "signed_in") return fail("unauthorized");
  const { rpID } = await relyingParty();
  const options = await generateRegistrationOptions({
    rpName: "ByeMoney",
    rpID,
    userName: state.user.email ?? "ByeMoney",
    userDisplayName: state.user.email ?? "ByeMoney",
    userID: new TextEncoder().encode(state.user.id),
    attestationType: "none",
    authenticatorSelection: {
      authenticatorAttachment: "platform",
      userVerification: "required",
      residentKey: "discouraged",
    },
    preferredAuthenticatorType: "localDevice",
  });
  await writeChallenge(state.user.id, "register", options.challenge);
  return ok(options);
}

/** Step 2: verify the new credential, store it in this device's lock cookie and count this session as unlocked. */
export async function enableAppLock(input: unknown): Promise<ActionResult> {
  const parsed = enableSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const state = await getSessionState();
  if (state.status !== "signed_in") return fail("unauthorized");
  const sessionId = sessionIdOf(state.user.claims);
  if (!sessionId) return fail("unexpected");

  const challenge = await takeChallenge(state.user.id, "register");
  if (!challenge) return fail("passkey_challenge_expired");
  const { rpID, origin } = await relyingParty();
  try {
    const result = await verifyRegistrationResponse({
      response: parsed.data.credential as unknown as RegistrationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });
    if (!result.verified) {
      await logEvent({ category: "security", action: "app_lock.enable", outcome: "failure", actorId: state.user.id });
      return fail("passkey_failed");
    }
    const lock: LockPayload = {
      v: 1,
      u: state.user.id,
      c: result.registrationInfo.credential.id,
      k: toBase64Url(result.registrationInfo.credential.publicKey),
      t: parsed.data.timeout ?? DEFAULT_LOCK_TIMEOUT,
    };
    await writeLock(lock);
    await writeUnlock(lock, sessionId);
    await rememberLockedSession(state.user.id, sessionId);
    await logEvent({
      category: "security",
      action: "app_lock.enable",
      actorId: state.user.id,
      details: { timeout: lock.t },
    });
    return ok();
  } catch (error) {
    console.error("[app-lock] registration failed", (error as Error).message);
    await logEvent({ category: "security", action: "app_lock.enable", outcome: "failure", actorId: state.user.id });
    return fail("passkey_failed");
  }
}

export async function setAppLockTimeout(input: unknown): Promise<ActionResult> {
  const parsed = timeoutSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const state = await getSessionState();
  if (state.status !== "signed_in") return fail("unauthorized");
  const sessionId = sessionIdOf(state.user.claims);
  const lock = await readLockState(state.user.id, sessionId);
  if (lock.status !== "unlocked" || !sessionId) return fail("not_found");
  const next = { ...lock.lock, t: parsed.data.timeout };
  await writeLock(next);
  await writeUnlock(next, sessionId);
  await logEvent({
    category: "security",
    action: "app_lock.timeout_changed",
    actorId: state.user.id,
    details: { timeout: next.t },
  });
  return ok();
}

export async function disableAppLock(): Promise<ActionResult> {
  const state = await getSessionState();
  if (state.status !== "signed_in") return fail("unauthorized");
  await clearAppLock();
  await forgetLockedSession(state.user.id, sessionIdOf(state.user.claims));
  await logEvent({ category: "security", action: "app_lock.disable", actorId: state.user.id });
  return ok();
}
