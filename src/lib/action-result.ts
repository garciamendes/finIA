/**
 * Every Server Action returns an ActionResult. Errors are stable, translatable
 * codes (looked up under `errors.<code>` in messages/*.json), never raw messages.
 */
export type ActionErrorCode =
  | "invalid_input"
  | "rate_limited"
  | "unauthorized"
  | "invalid_code"
  | "invalid_app_code"
  | "invalid_recovery_code"
  | "code_expired"
  | "passkey_failed"
  | "passkey_challenge_expired"
  | "passkey_not_supported"
  | "last_login_method"
  | "forbidden"
  | "not_found"
  | "last_owner"
  | "confirmation_mismatch"
  | "ai_disabled"
  | "ai_unavailable"
  | "ai_limit"
  | "ai_failed"
  | "bank_disabled"
  | "bank_auth"
  | "bank_item"
  | "bank_unavailable"
  | "bank_not_linked"
  | "tab_paid"
  | "last_tab_item"
  | "no_recipients"
  | "invalid_reminder_time"
  | "unexpected";

export type ActionResult<T = undefined> =
  { ok: true; data: T } | { ok: false; error: ActionErrorCode; retryAfterSeconds?: number };

export function ok<T>(data: T): ActionResult<T>;
export function ok(): ActionResult<undefined>;
export function ok<T>(data?: T): ActionResult<T | undefined> {
  return { ok: true, data };
}

export function fail(error: ActionErrorCode, extra?: { retryAfterSeconds?: number }): ActionResult<never> {
  return { ok: false, error, ...extra };
}
