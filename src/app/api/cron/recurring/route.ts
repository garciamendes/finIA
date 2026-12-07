import { timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db/client";
import { autoImportBankLines } from "@/features/bank/sync";
import {
  notifyExpectedIncome,
  notifySubscriptionIncreases,
  notifyUpcomingBills,
  notifyWeeklySummary,
} from "@/features/notifications/events";
import { pruneNotificationLog } from "@/lib/push/send";
import { serverEnv } from "@/lib/env.server";

export const dynamic = "force-dynamic";

function authorized(request: NextRequest): boolean {
  const secret = serverEnv().CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${secret}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Daily job (Vercel Cron, see vercel.json): posts every due occurrence of
 * recurring rules in all households, then sends "bills due tomorrow" and
 * "did you receive it?" (expected income, ADR-059) push notifications (once per user, household and day) and, on Mondays, the
 * weekly summary and subscription price rises, then imports new bank lines
 * for members who turned on automatic bank sync. Vercel sends `Authorization: Bearer
 * $CRON_SECRET`; anything else gets 401. Idempotent, so retries are safe.
 */
export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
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
  const imported = await autoImportBankLines().catch((error) => {
    console.error("[cron] bank import failed", error);
    return 0;
  });
  await pruneNotificationLog().catch(() => undefined);
  return NextResponse.json({ posted: Number(row?.posted ?? 0), notified, incomes, weekly, subscriptions, imported });
}
