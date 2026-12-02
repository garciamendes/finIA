"use client";

import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
} from "@simplewebauthn/browser";

/**
 * Browser half of the passkey flow. The server half lives in
 * `src/lib/auth/passkeys.ts` (Supabase native passkeys). Options are fetched
 * BEFORE the user taps so the WebAuthn call happens synchronously inside the
 * tap handler (iOS Safari requires a user gesture for credentials.create/get).
 */

const DEVICE_FLAG = "byemoney.passkey-on-device";

export function rememberPasskeyOnDevice() {
  try {
    localStorage.setItem(DEVICE_FLAG, "1");
  } catch {
    // Private mode / storage disabled: the flag is only a UX hint.
  }
}

export function hasPasskeyOnDevice(): boolean {
  try {
    return localStorage.getItem(DEVICE_FLAG) === "1";
  } catch {
    return false;
  }
}

export async function passkeySupport() {
  if (!browserSupportsWebAuthn()) return { webauthn: false, platform: false, autofill: false };
  const [platform, autofill] = await Promise.all([
    platformAuthenticatorIsAvailable().catch(() => false),
    browserSupportsWebAuthnAutofill().catch(() => false),
  ]);
  return { webauthn: true, platform, autofill };
}

type JsonRecord = Record<string, unknown>;

export function runRegistration(optionsJSON: JsonRecord) {
  return startRegistration({ optionsJSON: optionsJSON as never }) as Promise<unknown> as Promise<JsonRecord>;
}

export function runAuthentication(optionsJSON: JsonRecord, opts: { autofill?: boolean } = {}) {
  return startAuthentication({
    optionsJSON: optionsJSON as never,
    useBrowserAutofill: opts.autofill ?? false,
  }) as Promise<unknown> as Promise<JsonRecord>;
}

export function cancelCeremony() {
  WebAuthnAbortService.cancelCeremony();
}

/** True for user cancellations/aborts, which should not show an error toast. */
export function isUserCancellation(error: unknown): boolean {
  const name = (error as { name?: string })?.name;
  const code = (error as { code?: string })?.code;
  return name === "NotAllowedError" || name === "AbortError" || code === "ERROR_CEREMONY_ABORTED";
}
