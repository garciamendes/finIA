import { NextResponse } from "next/server";
import { unlockOptions } from "@/features/auth/app-lock-unlock";

export const dynamic = "force-dynamic";

/** WebAuthn options to unlock the app on this device (ADR-050). */
export async function POST() {
  return NextResponse.json(await unlockOptions(), { headers: { "cache-control": "no-store" } });
}
