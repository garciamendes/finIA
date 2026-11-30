import "server-only";
import { eq } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import { profiles, type Profile } from "@/db/schema";

/** Reads the caller's own profile under RLS. */
export async function getMyProfile(claims: JwtClaims): Promise<Profile | null> {
  return withRls(claims, async (tx) => {
    const [row] = await tx.select().from(profiles).where(eq(profiles.id, claims.sub)).limit(1);
    return row ?? null;
  });
}
