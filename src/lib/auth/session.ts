import "server-only";
import { cache } from "react";
import { redirect } from "@/i18n/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { JwtClaims } from "@/db/client";
import type { Locale } from "@/i18n/routing";

export type CurrentUser = { id: string; email: string | null; claims: JwtClaims };

/** Returns the signed-in user (JWT verified) or null. Cached per request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  const claims = data.claims as unknown as JwtClaims;
  return { id: claims.sub, email: (data.claims.email as string | undefined) ?? null, claims };
});

/** Like getCurrentUser, but redirects to the login page when signed out. */
export async function requireUser(locale: Locale): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect({ href: "/login", locale });
    throw new Error("unreachable");
  }
  return user;
}
