import { timingSafeEqual } from "node:crypto";
import { sql } from "drizzle-orm";
import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db/client";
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
 * recurring rules in all households. Vercel sends `Authorization: Bearer
 * $CRON_SECRET`; anything else gets 401. Idempotent, so retries are safe.
 */
export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const [row] = await db().execute<{ posted: number }>(sql`select private.generate_recurring(null) as posted`);
  return NextResponse.json({ posted: Number(row?.posted ?? 0) });
}
