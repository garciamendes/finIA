import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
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
    /** Household shown by default. Validated against membership on read. */
    currentHouseholdId: uuid("current_household_id").references((): AnyPgColumn => households.id, {
      onDelete: "set null",
    }),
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

export const ROLES = ["owner", "member", "viewer"] as const;

export const households = pgTable(
  "households",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** ISO 4217 code. One currency per household (multi-currency is out of scope). */
    currency: text("currency").notNull().default("BRL"),
    /** IANA time zone used for day/month bucketing. */
    timezone: text("timezone").notNull().default("America/Sao_Paulo"),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("households_name_length", sql`char_length(${t.name}) between 1 and 60`),
    check("households_currency_format", sql`${t.currency} ~ '^[A-Z]{3}$'`),
  ],
).enableRLS();

export const householdMembers = pgTable(
  "household_members",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    role: text("role", { enum: ROLES }).notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.householdId, t.userId] }),
    index("household_members_user_idx").on(t.userId),
    check("household_members_role_check", sql`${t.role} in ('owner', 'member', 'viewer')`),
  ],
).enableRLS();

/**
 * Invite links. Only the SHA-256 hash of the token is stored; the raw token
 * exists once, in the link shown to the owner.
 */
export const invites = pgTable(
  "invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    role: text("role", { enum: ["member", "viewer"] }).notNull(),
    label: text("label"),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedBy: uuid("used_by").references(() => authUsers.id, { onDelete: "set null" }),
    usedAt: timestamp("used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("invites_token_hash_key").on(t.tokenHash),
    index("invites_household_idx").on(t.householdId, t.createdAt),
    check("invites_role_check", sql`${t.role} in ('member', 'viewer')`),
    check("invites_token_hash_format", sql`${t.tokenHash} ~ '^[0-9a-f]{64}$'`),
    check("invites_label_length", sql`${t.label} is null or char_length(${t.label}) between 1 and 60`),
  ],
).enableRLS();

/** Append-only log of sensitive actions. Written only by SECURITY DEFINER functions. */
export const auditLog = pgTable(
  "audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").references(() => households.id, { onDelete: "set null" }),
    actorId: uuid("actor_id").references(() => authUsers.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetUserId: uuid("target_user_id").references(() => authUsers.id, { onDelete: "set null" }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_log_household_idx").on(t.householdId, t.createdAt)],
).enableRLS();

export type Profile = typeof profiles.$inferSelect;
export type Household = typeof households.$inferSelect;
export type HouseholdMember = typeof householdMembers.$inferSelect;
export type Invite = typeof invites.$inferSelect;
export type AuditLogEntry = typeof auditLog.$inferSelect;
