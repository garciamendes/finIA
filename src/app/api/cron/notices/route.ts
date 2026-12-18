import { NextResponse, type NextRequest } from "next/server";
import { sendNoticeReminders } from "@/features/notifications/events";
import { cronAuthorized } from "@/lib/cron";
import { logEvent } from "@/lib/audit/log";

export const dynamic = "force-dynamic";

/**
 * "Remind if not seen" sweep for household notices (ADR-060). Vercel Hobby runs
 * crons once a day, so this is called every 15 minutes by Supabase pg_cron
 * (docs/OPERATIONS.md); the daily cron and the live endpoint also sweep, as a
 * fallback. Needs `Authorization: Bearer $CRON_SECRET`. Idempotent.
 */
async function handle(request: NextRequest) {
  if (!cronAuthorized(request)) {
    await logEvent({ category: "system", action: "system.cron.notices", outcome: "denied" });
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const reminded = await sendNoticeReminders().catch((error) => {
    console.error("[cron] notice reminders failed", error);
    return 0;
  });
  await logEvent({ category: "system", action: "system.cron.notices", details: { reminded } });
  return NextResponse.json({ reminded });
}

export const GET = handle;
export const POST = handle;
