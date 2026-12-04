import "server-only";
import { cache } from "react";
import { redirect } from "@/i18n/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { JwtClaims } from "@/db/client";
import type { Locale } from "@/i18n/routing";
import { needsSecondStep } from "./mfa";

export type CurrentUser = { id: string; email: string | null; claims: JwtClaims };

export type SessionState =
  { status: "signed_out" } | { status: "second_step"; user: CurrentUser } | { status: "signed_in"; user: CurrentUser };

/**
 * The verified session, including whether it still owes the two-step
 * verification code (ADR-046). Cached per request.
 */
export const getSessionState = cache(async (): Promise<SessionState> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return { status: "signed_out" };
  const claims = data.claims as unknown as JwtClaims;
  const user = { id: claims.sub, email: (data.claims.email as string | undefined) ?? null, claims };
  return (await needsSecondStep(claims)) ? { status: "second_step", user } : { status: "signed_in", user };
});

/**
 * Returns the signed-in user (JWT verified) or null. A session that still owes
 * the two-step code counts as signed out, so no data is reachable with it.
 */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const state = await getSessionState();
  return state.status === "signed_in" ? state.user : null;
}

/** Like getCurrentUser, but redirects to the login (or second step) page. */
export async function requireUser(locale: Locale): Promise<CurrentUser> {
  const state = await getSessionState();
  if (state.status === "signed_in") return state.user;
  redirect({ href: state.status === "second_step" ? "/login/verify" : "/login", locale });
  throw new Error("unreachable");
}
