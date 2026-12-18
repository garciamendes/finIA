"use server";

import { fail, ok, type ActionResult } from "@/lib/action-result";
import { logEvent } from "@/lib/audit/log";
import { deleteRecoveryCodes, redeemRecoveryCode, remainingRecoveryCodes, replaceRecoveryCodes } from "@/lib/auth/mfa";
import { getSessionState, type CurrentUser } from "@/lib/auth/session";
import { APP_NAME } from "@/lib/config";
import { checkRateLimits, clientIp, RATE_LIMITS } from "@/lib/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { recoveryCodeSchema, totpCodeSchema, totpEnrollConfirmSchema } from "./schemas";

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

/** Rate limit shared by every code check (login step, turn off, new recovery codes). */
async function limitCodeChecks(userId: string) {
  const ip = await clientIp();
  return checkRateLimits([
    { key: `mfa:verify:user:${userId}`, rule: RATE_LIMITS.mfaVerifyPerUser },
    { key: `mfa:verify:ip:${ip}`, rule: RATE_LIMITS.mfaVerifyPerIp },
  ]);
}

async function verifiedTotpFactorId(supabase: Supabase): Promise<string | null> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) return null;
  return data.totp.find((f) => f.status === "verified")?.id ?? null;
}

/** Checks a 6-digit code against the user's app; on success the session becomes AAL2. */
async function verifyTotp(supabase: Supabase, user: CurrentUser, code: string): Promise<ActionResult> {
  const limit = await limitCodeChecks(user.id);
  if (!limit.allowed) return fail("rate_limited", { retryAfterSeconds: limit.retryAfterSeconds });
  const factorId = await verifiedTotpFactorId(supabase);
  if (!factorId) return fail("not_found");
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  await logEvent({
    category: "auth",
    action: "mfa.code_checked",
    outcome: error ? "failure" : "success",
    actorId: user.id,
    details: error ? { reason: error.code ?? "unknown" } : {},
  });
  if (error) return fail(error.code === "mfa_verification_failed" ? "invalid_app_code" : "unexpected");
  return ok();
}

export type TotpEnrollment = { factorId: string; qrCode: string; secret: string };

/** Step 1 of setup: a new (unverified) authenticator factor with its QR code. */
export async function startTotpEnrollment(): Promise<ActionResult<TotpEnrollment>> {
  const state = await getSessionState();
  if (state.status !== "signed_in") return fail("unauthorized");
  const supabase = await createSupabaseServerClient();

  const factors = await supabase.auth.mfa.listFactors();
  if (factors.error) return fail("unexpected");
  if (factors.data.totp.some((f) => f.status === "verified")) return fail("forbidden");
  // Leftovers from an abandoned setup would block a new one (one name per user).
  for (const factor of factors.data.all) {
    if (factor.factor_type === "totp" && factor.status === "unverified") {
      await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    issuer: APP_NAME,
    friendlyName: `${APP_NAME} ${new Date().toISOString().slice(0, 10)}`,
  });
  if (error || !data) {
    console.error("[mfa] enroll failed", error?.code, error?.status);
    return fail("unexpected");
  }
  return ok({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret });
}

/** Step 2 of setup: the first code turns it on and returns the recovery codes (shown once). */
export async function confirmTotpEnrollment(input: {
  factorId: string;
  code: string;
}): Promise<ActionResult<{ recoveryCodes: string[] }>> {
  const parsed = totpEnrollConfirmSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const state = await getSessionState();
  if (state.status !== "signed_in") return fail("unauthorized");

  const limit = await limitCodeChecks(state.user.id);
  if (!limit.allowed) return fail("rate_limited", { retryAfterSeconds: limit.retryAfterSeconds });

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId: parsed.data.factorId,
    code: parsed.data.code,
  });
  if (error) {
    await logEvent({ category: "security", action: "mfa.enabled", outcome: "failure", actorId: state.user.id });
    return fail(error.code === "mfa_verification_failed" ? "invalid_app_code" : "unexpected");
  }
  const recoveryCodes = await replaceRecoveryCodes(state.user.id);
  await logEvent({ category: "security", action: "mfa.enabled", actorId: state.user.id });
  return ok({ recoveryCodes });
}

/** Second step of login with the authenticator app. */
export async function verifyLoginTotp(input: { code: string }): Promise<ActionResult> {
  const parsed = totpCodeSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const state = await getSessionState();
  if (state.status === "signed_out") return fail("unauthorized");
  if (state.status !== "second_step") return ok();
  const supabase = await createSupabaseServerClient();
  return verifyTotp(supabase, state.user, parsed.data.code);
}

/** Second step of login with a recovery code: it turns two-step verification off. */
export async function redeemLoginRecoveryCode(input: { code: string }): Promise<ActionResult> {
  const parsed = recoveryCodeSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const state = await getSessionState();
  if (state.status !== "second_step") return fail("unauthorized");

  const limit = await limitCodeChecks(state.user.id);
  if (!limit.allowed) return fail("rate_limited", { retryAfterSeconds: limit.retryAfterSeconds });
  const redeemed = await redeemRecoveryCode(state.user.id, parsed.data.code);
  await logEvent({
    category: "security",
    action: "mfa.recovery_code_used",
    outcome: redeemed ? "success" : "failure",
    actorId: state.user.id,
    // A used code also turns two-step verification off.
    details: redeemed ? { mfaDisabled: true } : {},
  });
  return redeemed ? ok() : fail("invalid_recovery_code");
}

/** Turning it off asks for a current code, so a borrowed unlocked phone is not enough. */
export async function disableTotp(input: { code: string }): Promise<ActionResult> {
  const parsed = totpCodeSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const state = await getSessionState();
  if (state.status !== "signed_in") return fail("unauthorized");

  const supabase = await createSupabaseServerClient();
  const verified = await verifyTotp(supabase, state.user, parsed.data.code);
  if (!verified.ok) return verified;

  const factors = await supabase.auth.mfa.listFactors();
  if (factors.error) return fail("unexpected");
  for (const factor of factors.data.all) {
    if (factor.factor_type !== "totp") continue;
    const { error } = await supabase.auth.mfa.unenroll({ factorId: factor.id });
    if (error) return fail("unexpected");
  }
  await deleteRecoveryCodes(state.user.id);
  await logEvent({ category: "security", action: "mfa.disabled", actorId: state.user.id });
  // Drop the AAL2 claim from the cookie now that there is no factor behind it.
  await supabase.auth.refreshSession();
  return ok();
}

/** New recovery codes replace the old ones; also needs a current code. */
export async function regenerateRecoveryCodes(input: {
  code: string;
}): Promise<ActionResult<{ recoveryCodes: string[] }>> {
  const parsed = totpCodeSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const state = await getSessionState();
  if (state.status !== "signed_in") return fail("unauthorized");

  const supabase = await createSupabaseServerClient();
  const verified = await verifyTotp(supabase, state.user, parsed.data.code);
  if (!verified.ok) return verified;
  const recoveryCodes = await replaceRecoveryCodes(state.user.id);
  await logEvent({ category: "security", action: "mfa.recovery_codes_regenerated", actorId: state.user.id });
  return ok({ recoveryCodes });
}

export async function getRecoveryCodesLeft(): Promise<ActionResult<{ remaining: number }>> {
  const state = await getSessionState();
  if (state.status !== "signed_in") return fail("unauthorized");
  return ok({ remaining: await remainingRecoveryCodes(state.user.id) });
}
