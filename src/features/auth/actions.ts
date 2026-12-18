"use server";

import { headers } from "next/headers";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import {
  deletePasskey,
  finishPasskeyLogin,
  finishPasskeyRegistration,
  listPasskeys,
  renamePasskey,
  startPasskeyLogin,
  startPasskeyRegistration,
  type CredentialCreationOptionsJSON,
  type CredentialRequestOptionsJSON,
  type PasskeyChallenge,
} from "@/lib/auth/passkeys";
import { emailRef, logEvent } from "@/lib/audit/log";
import { clearAppLock, forgetLockedSession } from "@/lib/auth/app-lock";
import { canRemovePasskey, defaultPasskeyName } from "@/lib/auth/login-methods";
import { needsSecondStep } from "@/lib/auth/mfa";
import { getCurrentUser, getSessionState, sessionIdOf } from "@/lib/auth/session";
import { checkRateLimits, clientIp, RATE_LIMITS } from "@/lib/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/features/profile/queries";
import {
  emailSchema,
  otpVerifySchema,
  passkeyDeleteSchema,
  passkeyFinishSchema,
  passkeyRegisterFinishSchema,
  passkeyRenameSchema,
} from "./schemas";

type AuthErrorLike = { code?: string; status?: number } | null;

function mapOtpError(error: AuthErrorLike) {
  switch (error?.code) {
    case "otp_expired":
      return fail("invalid_code");
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return fail("rate_limited", { retryAfterSeconds: 60 });
    default:
      return fail("unexpected");
  }
}

/** Step 1 of email login: send a 6-digit code. Creates the account on first use. */
export async function requestEmailCode(input: { email: string; locale: string }): Promise<ActionResult> {
  const parsed = emailSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { email, locale } = parsed.data;

  const ip = await clientIp();
  const limit = await checkRateLimits([
    { key: `otp:req:email:${email}`, rule: RATE_LIMITS.otpRequestPerEmail },
    { key: `otp:req:ip:${ip}`, rule: RATE_LIMITS.otpRequestPerIp },
  ]);
  if (!limit.allowed) return fail("rate_limited", { retryAfterSeconds: limit.retryAfterSeconds });

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { shouldCreateUser: true, data: { locale } },
  });
  if (error) {
    console.error("[auth] signInWithOtp failed", error.code, error.status);
    await logEvent({
      category: "auth",
      action: "auth.login_code.requested",
      outcome: "failure",
      details: { accountRef: emailRef(email), reason: error.code ?? "unknown" },
    });
    return mapOtpError(error);
  }
  await logEvent({ category: "auth", action: "auth.login_code.requested", details: { accountRef: emailRef(email) } });
  return ok();
}

export type VerifyCodeResult = { suggestPasskey: boolean; secondStep: boolean };

/** Step 2 of email login: verify the code and start a session (httpOnly cookies). */
export async function verifyEmailCode(input: {
  email: string;
  token: string;
}): Promise<ActionResult<VerifyCodeResult>> {
  const parsed = otpVerifySchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { email, token } = parsed.data;

  const ip = await clientIp();
  const limit = await checkRateLimits([
    { key: `otp:verify:email:${email}`, rule: RATE_LIMITS.otpVerifyPerEmail },
    { key: `otp:verify:ip:${ip}`, rule: RATE_LIMITS.otpVerifyPerIp },
  ]);
  if (!limit.allowed) return fail("rate_limited", { retryAfterSeconds: limit.retryAfterSeconds });

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.verifyOtp({ email, token, type: "email" });
  if (error || !data.session) {
    await logEvent({
      category: "auth",
      action: "auth.login_code.verified",
      outcome: "failure",
      details: { accountRef: emailRef(email), reason: error?.code ?? "no_session" },
    });
    return mapOtpError(error);
  }
  await logEvent({
    category: "auth",
    action: "auth.login_code.verified",
    actorId: data.session.user.id,
    details: { accountRef: emailRef(email) },
  });

  const claims = (await supabase.auth.getClaims(data.session.access_token)).data?.claims;
  if (claims && (await needsSecondStep(claims as unknown as Parameters<typeof needsSecondStep>[0]))) {
    return ok({ suggestPasskey: false, secondStep: true });
  }

  // Offer Face ID after the first email login, unless the user already has a
  // passkey or dismissed the prompt.
  const [passkeys, profile] = await Promise.all([
    listPasskeys(supabase),
    getMyProfile({ sub: data.session.user.id, role: "authenticated" }),
  ]);
  const hasPasskey = passkeys.ok && passkeys.data.length > 0;
  return ok({ suggestPasskey: !hasPasskey && !profile?.passkeyPromptDismissedAt, secondStep: false });
}

export async function getPasskeyLoginOptions(): Promise<ActionResult<PasskeyChallenge<CredentialRequestOptionsJSON>>> {
  const ip = await clientIp();
  const limit = await checkRateLimits([{ key: `passkey:login:ip:${ip}`, rule: RATE_LIMITS.passkeyLoginPerIp }]);
  if (!limit.allowed) return fail("rate_limited", { retryAfterSeconds: limit.retryAfterSeconds });

  const supabase = await createSupabaseServerClient();
  const result = await startPasskeyLogin(supabase);
  return result.ok ? ok(result.data) : fail(result.error);
}

export async function completePasskeyLogin(input: unknown): Promise<ActionResult> {
  const parsed = passkeyFinishSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const supabase = await createSupabaseServerClient();
  const result = await finishPasskeyLogin(supabase, parsed.data.challengeId, parsed.data.credential);
  const user = result.ok ? (await supabase.auth.getUser()).data.user : null;
  await logEvent({
    category: "auth",
    action: "auth.passkey_login",
    outcome: result.ok ? "success" : "failure",
    actorId: user?.id ?? null,
    details: result.ok ? {} : { reason: result.error },
  });
  return result.ok ? ok() : fail(result.error);
}

export async function getPasskeyRegistrationOptions(): Promise<
  ActionResult<PasskeyChallenge<CredentialCreationOptionsJSON>>
> {
  if (!(await getCurrentUser())) return fail("unauthorized");
  const supabase = await createSupabaseServerClient();
  const result = await startPasskeyRegistration(supabase);
  return result.ok ? ok(result.data) : fail(result.error);
}

export async function completePasskeyRegistration(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = passkeyRegisterFinishSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  if (!(await getCurrentUser())) return fail("unauthorized");

  const name = parsed.data.name ?? defaultPasskeyName((await headers()).get("user-agent") ?? "");
  const supabase = await createSupabaseServerClient();
  const result = await finishPasskeyRegistration(supabase, parsed.data.challengeId, parsed.data.credential, name);
  await logEvent({
    category: "security",
    action: "passkey.added",
    outcome: result.ok ? "success" : "failure",
    actorId: (await getCurrentUser())?.id ?? null,
    targetId: result.ok ? result.data.id : null,
    details: result.ok ? { name } : { reason: result.error },
  });
  return result.ok ? ok(result.data) : fail(result.error);
}

export async function renameMyPasskey(input: { passkeyId: string; name: string }): Promise<ActionResult> {
  const parsed = passkeyRenameSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const user = await getCurrentUser();
  if (!user) return fail("unauthorized");
  const supabase = await createSupabaseServerClient();
  const result = await renamePasskey(supabase, parsed.data.passkeyId, parsed.data.name);
  await logEvent({
    category: "security",
    action: "passkey.renamed",
    outcome: result.ok ? "success" : "failure",
    actorId: user.id,
    targetId: parsed.data.passkeyId,
    details: { name: parsed.data.name },
  });
  return result.ok ? ok() : fail(result.error);
}

export async function deleteMyPasskey(input: { passkeyId: string }): Promise<ActionResult> {
  const parsed = passkeyDeleteSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const user = await getCurrentUser();
  if (!user) return fail("unauthorized");

  const supabase = await createSupabaseServerClient();
  const current = await listPasskeys(supabase);
  if (!current.ok) return fail(current.error);
  // Email code is always available today, but the guard keeps us honest if
  // that ever changes (e.g. an email-less account).
  if (!canRemovePasskey({ emailCode: true, passkeys: current.data.length })) return fail("last_login_method");

  const result = await deletePasskey(supabase, parsed.data.passkeyId);
  await logEvent({
    category: "security",
    action: "passkey.removed",
    outcome: result.ok ? "success" : "failure",
    actorId: user.id,
    targetId: parsed.data.passkeyId,
  });
  return result.ok ? ok() : fail(result.error);
}

/**
 * Signs out on this device. The app lock (ADR-050) goes with the session, so
 * signing out is also the way past the lock when Face ID is not available.
 */
export async function signOut(): Promise<ActionResult> {
  const state = await getSessionState();
  if (state.status !== "signed_out") {
    await forgetLockedSession(state.user.id, sessionIdOf(state.user.claims));
    await logEvent({ category: "auth", action: "auth.signed_out", actorId: state.user.id });
  }
  await clearAppLock();
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut({ scope: "local" });
  return ok();
}
