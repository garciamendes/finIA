import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import { serverEnv } from "@/lib/env.server";

/**
 * Privileged client (secret key, bypasses RLS). Server-only: importing this
 * from a Client Component fails the build thanks to `server-only`, and ESLint
 * blocks imports from client files (see eslint.config.mjs).
 * Not used in Phase 1; reserved for cron jobs and admin flows.
 */
export function createSupabaseAdminClient() {
  const key = serverEnv().SUPABASE_SECRET_KEY;
  if (!key) throw new Error("SUPABASE_SECRET_KEY is not configured");
  return createClient(publicEnv().NEXT_PUBLIC_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
