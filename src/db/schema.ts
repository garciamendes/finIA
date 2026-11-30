import { sql } from "drizzle-orm";
import { check, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { authUsers } from "drizzle-orm/supabase";

/**
 * Database schema (public schema only).
 *
 * Row Level Security policies, grants and triggers live in hand-written SQL
 * migrations under `supabase/migrations` (see docs/DECISIONS.md, ADR-005).
 * Every tenant table must enable RLS in the same migration that creates it.
 */

export const LOCALES = ["en", "pt-BR"] as const;
export const THEMES = ["light", "dark", "system"] as const;

export const profiles = pgTable(
  "profiles",
  {
    id: uuid("id")
      .primaryKey()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    displayName: text("display_name"),
    locale: text("locale", { enum: LOCALES }).notNull().default("en"),
    theme: text("theme", { enum: THEMES }).notNull().default("system"),
    passkeyPromptDismissedAt: timestamp("passkey_prompt_dismissed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("profiles_locale_check", sql`${t.locale} in ('en', 'pt-BR')`),
    check("profiles_theme_check", sql`${t.theme} in ('light', 'dark', 'system')`),
    check(
      "profiles_display_name_length",
      sql`${t.displayName} is null or char_length(${t.displayName}) between 1 and 80`,
    ),
  ],
).enableRLS();

/**
 * Fixed-window counters used to rate-limit unauthenticated endpoints
 * (OTP request/verify, passkey login, invite accept). Only reachable through the
 * server-side database connection; anon/authenticated have no grants.
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] })],
).enableRLS();

export type Profile = typeof profiles.$inferSelect;
