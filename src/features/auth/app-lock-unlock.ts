import "server-only";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/server";
import { z } from "zod";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import {
  readLockState,
  rememberLockedSession,
  relyingParty,
  takeChallenge,
  writeChallenge,
  writeUnlock,
} from "@/lib/auth/app-lock";
import { logEvent } from "@/lib/audit/log";
import { getSessionState, sessionIdOf } from "@/lib/auth/session";
import { credentialJsonSchema } from "./schemas";

/** Unlocking with Face ID / Touch ID (ADR-050). Called from the route handlers in `src/app/api/app-lock/`. */

const unlockSchema = z.object({ credential: credentialJsonSchema });

/** Step 1: a challenge for this device's credential only. */
export async function unlockOptions(): Promise<ActionResult<PublicKeyCredentialRequestOptionsJSON>> {
  const state = await getSessionState();
  if (state.status === "signed_out" || state.status === "second_step") return fail("unauthorized");
  const lock = await readLockState(state.user.id, sessionIdOf(state.user.claims));
  if (lock.status === "off") return fail("not_found");
  if (!lock.lock) return fail("passkey_failed");
  const { rpID } = await relyingParty();
  const options = await generateAuthenticationOptions({
    rpID,
    allowCredentials: [{ id: lock.lock.c, transports: ["internal", "hybrid"] }],
    userVerification: "required",
  });
  await writeChallenge(state.user.id, "unlock", options.challenge);
  return ok(options);
}

/** Step 2: verify the biometric check and mark this session unlocked. */
export async function unlock(input: unknown): Promise<ActionResult> {
  const parsed = unlockSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const state = await getSessionState();
  if (state.status === "signed_out" || state.status === "second_step") return fail("unauthorized");
  const sessionId = sessionIdOf(state.user.claims);
  if (!sessionId) return fail("unexpected");
  const lock = await readLockState(state.user.id, sessionId);
  if (lock.status === "off") return ok();
  if (!lock.lock) {
    await logEvent({
      category: "security",
      action: "app_lock.unlock",
      outcome: "denied",
      actorId: state.user.id,
      details: { reason: "lock_cookie_missing_or_invalid" },
    });
    return fail("passkey_failed");
  }

  const challenge = await takeChallenge(state.user.id, "unlock");
  if (!challenge) return fail("passkey_challenge_expired");
  const { rpID, origin } = await relyingParty();
  try {
    const result = await verifyAuthenticationResponse({
      response: parsed.data.credential as unknown as AuthenticationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      // Apple and most platform authenticators always report a counter of 0.
      credential: { id: lock.lock.c, publicKey: Buffer.from(lock.lock.k, "base64url"), counter: 0 },
      requireUserVerification: true,
    });
    if (!result.verified) {
      await logEvent({ category: "security", action: "app_lock.unlock", outcome: "failure", actorId: state.user.id });
      return fail("passkey_failed");
    }
    await writeUnlock(lock.lock, sessionId);
    await rememberLockedSession(state.user.id, sessionId);
    await logEvent({ category: "security", action: "app_lock.unlock", actorId: state.user.id });
    return ok();
  } catch (error) {
    console.error("[app-lock] unlock failed", (error as Error).message);
    await logEvent({ category: "security", action: "app_lock.unlock", outcome: "failure", actorId: state.user.id });
    return fail("passkey_failed");
  }
}
