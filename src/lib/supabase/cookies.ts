import type { CookieOptionsWithName } from "@supabase/ssr";

/**
 * Auth cookies are httpOnly: the browser never reads the session directly.
 * Every auth operation (OTP, passkeys, sign-out) runs in Server Actions, and the
 * only browser-side auth code is the WebAuthn ceremony itself.
 */
export const AUTH_COOKIE_OPTIONS: CookieOptionsWithName = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
};
