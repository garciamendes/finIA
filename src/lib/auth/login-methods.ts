/**
 * Login-method bookkeeping. Email code is always available (it is the recovery
 * path and cannot be removed), so it always counts as one method.
 * Kept as a pure function so the "never delete the last login method" rule is
 * unit-tested and stays correct if email login ever becomes optional.
 */
export type LoginMethods = {
  emailCode: boolean;
  passkeys: number;
};

export function countLoginMethods(methods: LoginMethods): number {
  return (methods.emailCode ? 1 : 0) + methods.passkeys;
}

export function canRemovePasskey(methods: LoginMethods): boolean {
  if (methods.passkeys <= 0) return false;
  return countLoginMethods(methods) > 1;
}

/** Suggested passkey name from the user agent, e.g. "iPhone", "Mac", "Android". */
export function defaultPasskeyName(userAgent: string): string {
  const ua = userAgent.toLowerCase();
  if (ua.includes("iphone")) return "iPhone";
  if (ua.includes("ipad")) return "iPad";
  if (ua.includes("android")) return "Android";
  if (ua.includes("macintosh") || ua.includes("mac os")) return "Mac";
  if (ua.includes("windows")) return "Windows";
  if (ua.includes("linux")) return "Linux";
  return "Passkey";
}
