import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { withRls, type JwtClaims } from "@/db/client";
import { eventLog, profiles } from "@/db/schema";

export const EVENT_CATEGORIES = ["auth", "security", "data", "api", "system"] as const;
export type EventCategoryFilter = (typeof EVENT_CATEGORIES)[number];

export type EventRow = {
  id: string;
  occurredAt: Date;
  category: string;
  action: string;
  outcome: "success" | "failure" | "denied";
  actorId: string | null;
  actorName: string | null;
  targetTable: string | null;
  ip: string | null;
  userAgent: string | null;
  sensitive: boolean;
  sensitiveFields: string[];
};

/**
 * Latest events the reader may see (RLS, ADR-066): their own, plus their
 * household's when they are its owner.
 */
export async function listEvents(
  claims: JwtClaims,
  opts: { category?: EventCategoryFilter | null; limit?: number } = {},
): Promise<EventRow[]> {
  const actor = alias(profiles, "actor_profile");
  return withRls(claims, (tx) =>
    tx
      .select({
        id: eventLog.id,
        occurredAt: eventLog.occurredAt,
        category: eventLog.category,
        action: eventLog.action,
        outcome: sql<EventRow["outcome"]>`${eventLog.outcome}`,
        actorId: eventLog.actorId,
        actorName: sql<string | null>`coalesce(nullif(${actor.displayName}, ''), split_part(${actor.email}, '@', 1))`,
        targetTable: eventLog.targetTable,
        ip: eventLog.ip,
        userAgent: eventLog.userAgent,
        sensitive: eventLog.sensitive,
        sensitiveFields: eventLog.sensitiveFields,
      })
      .from(eventLog)
      .leftJoin(actor, eq(actor.id, eventLog.actorId))
      .where(and(opts.category ? eq(eventLog.category, opts.category) : undefined))
      .orderBy(desc(eventLog.occurredAt))
      .limit(opts.limit ?? 200),
  );
}
