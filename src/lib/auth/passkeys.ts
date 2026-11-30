import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionErrorCode } from "@/lib/action-result";

/**
 * Single adapter for Supabase Auth's passkey API (beta, see docs/DECISIONS.md ADR-003).
 *
 * All passkey calls go through this module so an API change in
 * `@supabase/supabase-js` (pinned) is contained here. We use the two-step API
 * on the server so the session lands in httpOnly cookies; the browser only runs
 * the WebAuthn ceremony (see `src/features/auth/webauthn-client.ts`).
 *
 * If the native API ever has to be replaced (custom SimpleWebAuthn server that
 * mints Supabase sessions), only this file and its callers' types change.
 */

type PasskeyCapableClient = Pick<SupabaseClient, "auth">;

// JSON-serialisable WebAuthn payloads (W3C Level 3 JSON format).
export type CredentialCreationOptionsJSON = Record<string, unknown>;
export type CredentialRequestOptionsJSON = Record<string, unknown>;
export type CredentialResponseJSON = Record<string, unknown>;

export type PasskeyChallenge<TOptions> = {
  challengeId: string;
  options: TOptions;
  /** UNIX seconds. */
  expiresAt: number;
};

export type PasskeySummary = {
  id: string;
  name: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};

export type PasskeyResult<T> = { ok: true; data: T } | { ok: false; error: ActionErrorCode };

type MaybeAuthError = { code?: string; name?: string; message?: string; status?: number } | null | undefined;

export function mapPasskeyError(error: MaybeAuthError): ActionErrorCode {
  const code = error?.code ?? "";
  if (code === "webauthn_challenge_expired") return "passkey_challenge_expired";
  if (code === "session_not_found" || error?.name === "AuthSessionMissingError") return "unauthorized";
  if (code === "over_request_rate_limit") return "rate_limited";
  if (code.includes("passkey") || code.includes("webauthn")) return "passkey_failed";
  return "passkey_failed";
}

export async function startPasskeyLogin(
  supabase: PasskeyCapableClient,
): Promise<PasskeyResult<PasskeyChallenge<CredentialRequestOptionsJSON>>> {
  const { data, error } = await supabase.auth.passkey.startAuthentication();
  if (error || !data) return { ok: false, error: mapPasskeyError(error) };
  return {
    ok: true,
    data: {
      challengeId: data.challenge_id,
      options: data.options as unknown as CredentialRequestOptionsJSON,
      expiresAt: data.expires_at,
    },
  };
}

/** Verifies the assertion and stores the session (cookies) on success. */
export async function finishPasskeyLogin(
  supabase: PasskeyCapableClient,
  challengeId: string,
  credential: CredentialResponseJSON,
): Promise<PasskeyResult<{ userId: string }>> {
  const { data, error } = await supabase.auth.passkey.verifyAuthentication({
    challengeId,
    credential: credential as never,
  });
  if (error || !data?.session || !data.user) return { ok: false, error: mapPasskeyError(error) };
  return { ok: true, data: { userId: data.user.id } };
}

export async function startPasskeyRegistration(
  supabase: PasskeyCapableClient,
): Promise<PasskeyResult<PasskeyChallenge<CredentialCreationOptionsJSON>>> {
  const { data, error } = await supabase.auth.passkey.startRegistration();
  if (error || !data) return { ok: false, error: mapPasskeyError(error) };
  return {
    ok: true,
    data: {
      challengeId: data.challenge_id,
      options: data.options as unknown as CredentialCreationOptionsJSON,
      expiresAt: data.expires_at,
    },
  };
}

export async function finishPasskeyRegistration(
  supabase: PasskeyCapableClient,
  challengeId: string,
  credential: CredentialResponseJSON,
  friendlyName?: string,
): Promise<PasskeyResult<{ id: string }>> {
  const { data, error } = await supabase.auth.passkey.verifyRegistration({
    challengeId,
    credential: credential as never,
  });
  if (error || !data) return { ok: false, error: mapPasskeyError(error) };
  if (friendlyName) {
    // Naming is cosmetic: a failure here must not fail the registration.
    await supabase.auth.passkey.update({ passkeyId: data.id, friendlyName });
  }
  return { ok: true, data: { id: data.id } };
}

export async function listPasskeys(supabase: PasskeyCapableClient): Promise<PasskeyResult<PasskeySummary[]>> {
  const { data, error } = await supabase.auth.passkey.list();
  if (error || !data) return { ok: false, error: mapPasskeyError(error) };
  return {
    ok: true,
    data: data.map((p) => ({
      id: p.id,
      name: p.friendly_name ?? null,
      createdAt: p.created_at,
      lastUsedAt: p.last_used_at ?? null,
    })),
  };
}

export async function renamePasskey(
  supabase: PasskeyCapableClient,
  passkeyId: string,
  name: string,
): Promise<PasskeyResult<undefined>> {
  const { error } = await supabase.auth.passkey.update({ passkeyId, friendlyName: name });
  if (error) return { ok: false, error: mapPasskeyError(error) };
  return { ok: true, data: undefined };
}

export async function deletePasskey(
  supabase: PasskeyCapableClient,
  passkeyId: string,
): Promise<PasskeyResult<undefined>> {
  const { error } = await supabase.auth.passkey.delete({ passkeyId });
  if (error) return { ok: false, error: mapPasskeyError(error) };
  return { ok: true, data: undefined };
}
