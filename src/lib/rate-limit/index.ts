import "server-only";
import { lt, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { db } from "@/db/client";
import { rateLimits } from "@/db/schema";
import { logEvent } from "@/lib/audit/log";
import { serverEnv } from "@/lib/env.server";
import { consume, RATE_LIMITS, type RateLimitRule, type RateLimitStore } from "./core";

const dbStore: RateLimitStore = {
  async increment(key, windowStart) {
    const [row] = await db()
      .insert(rateLimits)
      .values({ key, windowStart, count: 1 })
      .onConflictDoUpdate({
        target: [rateLimits.key, rateLimits.windowStart],
        set: { count: sql`${rateLimits.count} + 1` },
      })
      .returning({ count: rateLimits.count });
    // Opportunistic cleanup of windows older than a day (~1% of calls).
    if (Math.random() < 0.01) {
      await db()
        .delete(rateLimits)
        .where(lt(rateLimits.windowStart, new Date(Date.now() - 24 * 60 * 60 * 1000)));
    }
    return row?.count ?? 1;
  },
};

/** Best-effort client IP (Vercel sets x-forwarded-for / x-real-ip). */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

/**
 * Checks every (key, rule) pair; returns the longest retry-after when any is
 * exceeded. Fails open if the database is unreachable so a DB blip does not
 * lock everyone out (Supabase Auth keeps its own server-side limits).
 */
export async function checkRateLimits(
  checks: Array<{ key: string; rule: RateLimitRule }>,
): Promise<{ allowed: true } | { allowed: false; retryAfterSeconds: number }> {
  if (serverEnv().RATE_LIMIT_DISABLED) return { allowed: true };
  let retryAfter = 0;
  for (const { key, rule } of checks) {
    try {
      const decision = await consume(dbStore, key, rule);
      if (!decision.allowed) {
        retryAfter = Math.max(retryAfter, decision.retryAfterSeconds);
        const ruleName = Object.entries(RATE_LIMITS).find(([, r]) => r === rule)?.[0] ?? "custom";
        await logEvent({
          category: "security",
          action: "rate_limit.blocked",
          outcome: "denied",
          details: { rule: ruleName },
        });
      }
    } catch (error) {
      console.error("[rate-limit] store unavailable, failing open", error);
    }
  }
  return retryAfter > 0 ? { allowed: false, retryAfterSeconds: retryAfter } : { allowed: true };
}

export { RATE_LIMITS } from "./core";
