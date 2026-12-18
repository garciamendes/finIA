import { NextResponse } from "next/server";
import { readLockState, rememberLockedSession, writeUnlock } from "@/lib/auth/app-lock";
import { getSessionState, sessionIdOf } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

/**
 * Keeps the app lock's unlock fresh while the app is open and visible
 * (ADR-050). Once the app has been closed or in the background for longer
 * than the chosen timeout, the unlock expires and the next visit asks for
 * Face ID again. Answers `locked: true` when that already happened.
 */
export async function POST() {
  const state = await getSessionState();
  if (state.status === "signed_out" || state.status === "second_step") {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (state.status === "locked") return NextResponse.json({ locked: true });
  const sessionId = sessionIdOf(state.user.claims);
  const lock = await readLockState(state.user.id, sessionId);
  if (lock.status === "unlocked" && sessionId) {
    await writeUnlock(lock.lock, sessionId);
    // Sessions that turned the lock on before ADR-065 get their server record here.
    await rememberLockedSession(state.user.id, sessionId);
  }
  return NextResponse.json({ locked: false });
}
