import "server-only";
import { cache } from "react";
import { redirect } from "@/i18n/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { JwtClaims } from "@/db/client";
import type { Locale } from "@/i18n/routing";
import { readLockState } from "./app-lock";
import { needsSecondStep } from "./mfa";

export type CurrentUser = { id: string; email: string | null; claims: JwtClaims };

export type SessionState =
  | { status: "signed_out" }
  | { status: "second_step"; user: CurrentUser }
  /** Signed in, but this device has the app lock on and the session is not unlocked (ADR-050). */
  | { status: "locked"; user: CurrentUser }
  | { status: "signed_in"; user: CurrentUser };

/**
 * The verified session, including whether it still owes the two-step
 * verification code (ADR-046) or the Face ID unlock of this device (ADR-050).
 * Cached per request.
 */
export const getSessionState = cache(async (): Promise<SessionState> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return { status: "signed_out" };
  const claims = data.claims as unknown as JwtClaims;
  const user = { id: claims.sub, email: (data.claims.email as string | undefined) ?? null, claims };
  if (await needsSecondStep(claims)) return { status: "second_step", user };
  const lock = await readLockState(user.id, sessionIdOf(claims));
  return lock.status === "locked" ? { status: "locked", user } : { status: "signed_in", user };
});

export function sessionIdOf(claims: JwtClaims): string | null {
  return typeof claims.session_id === "string" ? claims.session_id : null;
}

/**
 * Returns the signed-in user (JWT verified) or null. A session that still owes
 * the two-step code, or a locked one, counts as signed out, so no data is
 * reachable with it.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const state = await getSessionState();
  return state.status === "signed_in" ? state.user : null;
}

/** Like getCurrentUser, but redirects to the login (or second step) page. */
export async function requireUser(locale: Locale): Promise<CurrentUser> {
  const state = await getSessionState();
  if (state.status === "signed_in") return state.user;
  const href = state.status === "second_step" ? "/login/verify" : state.status === "locked" ? "/unlock" : "/login";
  redirect({ href, locale });
  throw new Error("unreachable");
}
