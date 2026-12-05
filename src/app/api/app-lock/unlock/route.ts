import { NextResponse, type NextRequest } from "next/server";
import { unlock } from "@/features/auth/app-lock-unlock";

export const dynamic = "force-dynamic";

/** Verifies Face ID / Touch ID and unlocks this session (ADR-050). */
export async function POST(request: NextRequest) {
  const body: unknown = await request.json().catch(() => null);
  return NextResponse.json(await unlock(body), { headers: { "cache-control": "no-store" } });
}
