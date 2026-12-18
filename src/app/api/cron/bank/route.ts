import { NextResponse, type NextRequest } from "next/server";
import { syncAllBanks } from "@/features/bank/sync";
import { cronAuthorized } from "@/lib/cron";
import { logEvent } from "@/lib/audit/log";

export const dynamic = "force-dynamic";
/** Reading the bank can take a few seconds per account. */
export const maxDuration = 60;

/**
 * Bank sync for every member who linked accounts (ADR-063): new lines when
 * automatic import is on, and the balance. Vercel Hobby runs crons once a day,
 * so this is called every hour by Supabase pg_cron (docs/OPERATIONS.md); the
 * daily cron also syncs, as a fallback. Needs `Authorization: Bearer
 * $CRON_SECRET`. Idempotent.
 */
async function handle(request: NextRequest) {
  if (!cronAuthorized(request)) {
    await logEvent({ category: "system", action: "system.cron.bank", outcome: "denied" });
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const imported = await syncAllBanks().catch((error) => {
    console.error("[cron] bank sync failed", error);
    return 0;
  });
  await logEvent({ category: "system", action: "system.cron.bank", details: { imported } });
  return NextResponse.json({ imported });
}

export const GET = handle;
export const POST = handle;
