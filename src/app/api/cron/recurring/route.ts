import { sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db/client";
import { syncAllBanks } from "@/features/bank/sync";
import {
  notifyExpectedIncome,
  notifySubscriptionIncreases,
  sendNoticeReminders,
  notifyUpcomingBills,
  notifyWeeklySummary,
} from "@/features/notifications/events";
import { pruneNotificationLog } from "@/lib/push/send";
import { cronAuthorized } from "@/lib/cron";
import { logEvent } from "@/lib/audit/log";

export const dynamic = "force-dynamic";

/**
 * Daily job (Vercel Cron, see vercel.json): posts every due occurrence of
 * recurring rules in all households, then sends "bills due tomorrow" and
 * "did you receive it?" (expected income, ADR-059) push notifications (once per user, household and day) and, on Mondays, the
 * weekly summary and subscription price rises, then syncs linked bank
 * accounts (new lines for members who turned on automatic import, and the
 * balance; hourly from /api/cron/bank when that schedule is set up). Vercel sends `Authorization: Bearer
 * $CRON_SECRET`; anything else gets 401. Idempotent, so retries are safe.
 */
export async function GET(request: NextRequest) {
  if (!cronAuthorized(request)) {
    await logEvent({ category: "system", action: "system.cron.daily", outcome: "denied" });
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const [row] = await db().execute<{ posted: number }>(sql`select private.generate_recurring(null) as posted`);
  const notified = await notifyUpcomingBills().catch((error) => {
    console.error("[cron] bill notifications failed", error);
    return 0;
  });
  const incomes = await notifyExpectedIncome().catch((error) => {
    console.error("[cron] income notifications failed", error);
    return 0;
  });
  const weekly = await notifyWeeklySummary().catch((error) => {
    console.error("[cron] weekly summary failed", error);
    return 0;
  });
  const subscriptions = await notifySubscriptionIncreases().catch((error) => {
    console.error("[cron] subscription alerts failed", error);
    return 0;
  });
  const imported = await syncAllBanks().catch((error) => {
    console.error("[cron] bank import failed", error);
    return 0;
  });
  // Normally every 15 minutes from /api/cron/notices; this catches up if that schedule is not set up.
  const reminders = await sendNoticeReminders().catch((error) => {
    console.error("[cron] notice reminders failed", error);
    return 0;
  });
  await pruneNotificationLog().catch(() => undefined);
  const [pruned] = await db()
    .execute<{ pruned: number }>(sql`select private.prune_event_log() as pruned`)
    .catch((error) => {
      console.error("[cron] event log prune failed", error);
      return [{ pruned: 0 }];
    });
  const result = {
    posted: Number(row?.posted ?? 0),
    notified,
    incomes,
    weekly,
    subscriptions,
    imported,
    reminders,
    prunedEvents: Number(pruned?.pruned ?? 0),
  };
  await logEvent({ category: "system", action: "system.cron.daily", details: result });
  return NextResponse.json(result);
}
