import type { NOTIFICATION_KINDS } from "@/db/schema";

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** What the service worker shows. `url` is a same-origin path. */
export type PushMessage = { title: string; body: string; url: string; tag?: string };

export type Preferences = Record<NotificationKind, boolean>;

export const DEFAULT_PREFERENCES: Preferences = {
  bills: true,
  budgets: true,
  invites: true,
  goals: true,
  weekly: true,
  subscriptions: true,
  incomes: true,
  notices: true,
  payments: true,
};

/**
 * Who gets a notification: the given users minus `exclude`, who want this
 * kind (no saved preferences means everything on) and have at least one device.
 */
export function pickRecipients(
  userIds: string[],
  kind: NotificationKind,
  prefs: Map<string, Preferences>,
  devices: Map<string, number>,
  exclude?: string | null,
): string[] {
  return [...new Set(userIds)].filter(
    (id) => id !== exclude && (prefs.get(id) ?? DEFAULT_PREFERENCES)[kind] && (devices.get(id) ?? 0) > 0,
  );
}

/** Goal milestones (percent) reached when progress moves from `before` to `after`. */
export const GOAL_MILESTONES = [50, 100] as const;
export function crossedMilestones(beforePercent: number, afterPercent: number): number[] {
  return GOAL_MILESTONES.filter((m) => beforePercent < m && afterPercent >= m);
}

/** Decodes a base64url VAPID public key for `pushManager.subscribe`. */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
