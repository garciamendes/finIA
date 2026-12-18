import "server-only";
import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { db } from "@/db/client";
import { eventLog } from "@/db/schema";
import { maskIp, redact } from "./redact";

/**
 * Audit trail for app events (ADR-066): sign-ins, security changes, API calls
 * and jobs. Row changes in user tables are logged by a database trigger, so
 * this covers what happens outside the database.
 *
 * Every event is also printed as one JSON line (`[event] {...}`) so it shows
 * in the hosting logs. Neither copy holds sensitive values: they are masked
 * and listed in `sensitiveFields` (see `redact`).
 *
 * Logging never breaks the request: failures are reported and swallowed.
 */

export type EventCategory = "auth" | "security" | "data" | "api" | "system";
export type EventOutcome = "success" | "failure" | "denied";

export type AppEvent = {
  category: EventCategory;
  /** Dotted name, e.g. `auth.login_code.verified`. */
  action: string;
  outcome?: EventOutcome;
  actorId?: string | null;
  householdId?: string | null;
  targetTable?: string | null;
  targetId?: string | null;
  /** Anything useful; masked before it is stored. */
  details?: Record<string, unknown>;
  /** Extra keys of `details` to mask, beyond the built-in rules. */
  sensitive?: readonly string[];
};

async function requestContext(): Promise<{ ip: string | null; userAgent: string | null }> {
  try {
    const h = await headers();
    const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null;
    return { ip: maskIp(ip), userAgent: h.get("user-agent")?.slice(0, 200) ?? null };
  } catch {
    // Outside a request (cron helpers called from scripts).
    return { ip: null, userAgent: null };
  }
}

export async function logEvent(event: AppEvent): Promise<void> {
  try {
    const { details, sensitiveFields } = redact(event.details ?? {}, event.sensitive);
    const context = await requestContext();
    // The IP is already cut to its network part (maskIp), so it is not flagged.
    const flagged = sensitiveFields;
    const row = {
      category: event.category,
      action: event.action,
      outcome: event.outcome ?? "success",
      actorId: event.actorId ?? null,
      householdId: event.householdId ?? null,
      targetTable: event.targetTable ?? null,
      targetId: event.targetId ?? null,
      ip: context.ip,
      userAgent: context.userAgent,
      sensitive: flagged.length > 0,
      sensitiveFields: flagged,
      details,
    };
    console.info(`[event] ${JSON.stringify(row)}`);
    await db().insert(eventLog).values(row);
  } catch (error) {
    console.error("[event] could not log", event.action, (error as Error).message);
  }
}

/**
 * A stable reference to an e-mail address that does not reveal it (first 12
 * hex chars of its SHA-256), to tie failed sign-ins to one account.
 */
export function emailRef(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase(), "utf8").digest("hex").slice(0, 12);
}
