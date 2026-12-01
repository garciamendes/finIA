import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import webpush from "web-push";
import { db } from "@/db/client";
import { notificationLog, notificationPreferences, profiles, pushSubscriptions } from "@/db/schema";
import type { Locale } from "@/i18n/routing";
import { serverEnv } from "@/lib/env.server";
import { pickRecipients, type NotificationKind, type Preferences, type PushMessage } from "./message";

/** True when VAPID keys are set. Without them push is quietly off. */
export function pushConfigured(): boolean {
  const env = serverEnv();
  return Boolean(env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT && env.NEXT_PUBLIC_VAPID_PUBLIC_KEY);
}

let configured = false;
function configure() {
  if (configured) return;
  const env = serverEnv();
  webpush.setVapidDetails(env.VAPID_SUBJECT!, env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, env.VAPID_PRIVATE_KEY!);
  configured = true;
}

type Subscription = { id: string; userId: string; endpoint: string; p256dh: string; auth: string };

/** Sends one message to every device of a user; drops endpoints the push service says are gone. */
export async function deliver(subs: Subscription[], message: PushMessage): Promise<number> {
  configure();
  let sent = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(message),
          { TTL: 60 * 60 * 24, urgency: "normal", timeout: 10_000 },
        );
        sent++;
        await db().update(pushSubscriptions).set({ lastSuccessAt: new Date() }).where(eq(pushSubscriptions.id, s.id));
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await db().delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
        } else {
          console.error("[push] delivery failed", status ?? error);
        }
      }
    }),
  );
  return sent;
}

/**
 * Notifies users who opted in to `kind`, once per (user, key): the key is
 * recorded in `notification_log` first, so retries and repeated events stay
 * quiet. `build` writes the message in each recipient's language.
 * Runs with the server connection (it reads other users' devices), so callers
 * must pass only users entitled to the information (household members).
 */
export async function notify(input: {
  userIds: string[];
  kind: NotificationKind;
  key: string;
  exclude?: string | null;
  build: (locale: Locale) => Promise<PushMessage>;
}): Promise<number> {
  if (!pushConfigured() || input.userIds.length === 0) return 0;
  const ids = [...new Set(input.userIds)];
  const [prefRows, subs, people] = await Promise.all([
    db().select().from(notificationPreferences).where(inArray(notificationPreferences.userId, ids)),
    db()
      .select({
        id: pushSubscriptions.id,
        userId: pushSubscriptions.userId,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
      })
      .from(pushSubscriptions)
      .where(inArray(pushSubscriptions.userId, ids)),
    db().select({ id: profiles.id, locale: profiles.locale }).from(profiles).where(inArray(profiles.id, ids)),
  ]);
  const prefs = new Map<string, Preferences>(prefRows.map((p) => [p.userId, p]));
  const devices = new Map<string, number>();
  for (const s of subs) devices.set(s.userId, (devices.get(s.userId) ?? 0) + 1);
  const recipients = pickRecipients(ids, input.kind, prefs, devices, input.exclude);
  if (recipients.length === 0) return 0;

  const fresh = await db()
    .insert(notificationLog)
    .values(recipients.map((userId) => ({ userId, key: input.key })))
    .onConflictDoNothing()
    .returning({ userId: notificationLog.userId });
  const localeOf = new Map(people.map((p) => [p.id, p.locale]));
  const messages = new Map<Locale, PushMessage>();
  let sent = 0;
  for (const { userId } of fresh) {
    const locale = localeOf.get(userId) ?? "en";
    if (!messages.has(locale)) messages.set(locale, await input.build(locale));
    sent += await deliver(
      subs.filter((s) => s.userId === userId),
      messages.get(locale)!,
    );
  }
  return sent;
}

/** Household members, optionally only some roles. Server connection; for notification targeting only. */
export async function householdMemberIds(householdId: string, roles?: ("owner" | "member" | "viewer")[]) {
  const rows = await db().execute<{ user_id: string }>(sql`
    select user_id from public.household_members
    where household_id = ${householdId} ${roles ? sql`and role in ${roles}` : sql``}
  `);
  return rows.map((r) => r.user_id);
}

/** Deletes log rows older than 90 days (called by the daily cron). */
export async function pruneNotificationLog() {
  await db()
    .delete(notificationLog)
    .where(and(sql`${notificationLog.createdAt} < now() - interval '90 days'`));
}
