/** App lock settings shared by the server and the browser (ADR-050). No Node imports here. */

/** Inactivity timeouts offered, in minutes. 0 = as soon as the app is left. */
export const LOCK_TIMEOUTS = [0, 1, 5, 15] as const;
export type LockTimeout = (typeof LOCK_TIMEOUTS)[number];
export const DEFAULT_LOCK_TIMEOUT: LockTimeout = 1;

/** How often the app shell refreshes the unlock while visible. */
export const HEARTBEAT_SECONDS = 30;

export function isLockTimeout(value: unknown): value is LockTimeout {
  return (LOCK_TIMEOUTS as readonly unknown[]).includes(value);
}
