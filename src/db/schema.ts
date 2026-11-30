import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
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

// ---------------------------------------------------------------------------
// Core finance (Phase 3). Money is always integer minor units (cents).
// ---------------------------------------------------------------------------

export const ACCOUNT_TYPES = ["checking", "savings", "cash", "investment", "credit_card"] as const;
export const ACCOUNT_OWNERSHIP = ["shared", "personal"] as const;
export const CATEGORY_KINDS = ["expense", "income"] as const;
export const TRANSACTION_TYPES = ["expense", "income", "transfer"] as const;

/** Palette keys (mapped to light/dark colors in the UI), never raw hex. */
export const COLOR_KEYS = [
  "slate",
  "red",
  "orange",
  "amber",
  "lime",
  "green",
  "teal",
  "cyan",
  "sky",
  "blue",
  "indigo",
  "violet",
  "fuchsia",
  "pink",
  "rose",
] as const;

export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type", { enum: ACCOUNT_TYPES }).notNull(),
    ownership: text("ownership", { enum: ACCOUNT_OWNERSHIP }).notNull().default("shared"),
    /** Set only for personal accounts: the member who owns it. */
    ownerUserId: uuid("owner_user_id").references(() => authUsers.id, { onDelete: "set null" }),
    initialBalanceMinor: bigint("initial_balance_minor", { mode: "number" }).notNull().default(0),
    color: text("color", { enum: COLOR_KEYS }).notNull().default("indigo"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("accounts_household_idx").on(t.householdId),
    // Lets child tables reference (id, household_id) so rows can never point across households.
    uniqueIndex("accounts_id_household_key").on(t.id, t.householdId),
    check("accounts_name_length", sql`char_length(${t.name}) between 1 and 60`),
    check("accounts_type_check", sql`${t.type} in ('checking', 'savings', 'cash', 'investment', 'credit_card')`),
    check("accounts_ownership_check", sql`${t.ownership} in ('shared', 'personal')`),
    check(
      "accounts_personal_owner",
      sql`(${t.ownership} = 'shared' and ${t.ownerUserId} is null) or ${t.ownership} = 'personal'`,
    ),
    check("accounts_color_format", sql`${t.color} ~ '^[a-z]{3,10}$'`),
  ],
).enableRLS();

/** Extra settings for `credit_card` accounts (invoices arrive in Phase 4). */
export const creditCardDetails = pgTable(
  "credit_card_details",
  {
    accountId: uuid("account_id").primaryKey(),
    householdId: uuid("household_id").notNull(),
    closingDay: smallint("closing_day").notNull(),
    dueDay: smallint("due_day").notNull(),
    limitMinor: bigint("limit_minor", { mode: "number" }),
  },
  (t) => [
    foreignKey({
      columns: [t.accountId, t.householdId],
      foreignColumns: [accounts.id, accounts.householdId],
      name: "credit_card_details_account_fk",
    }).onDelete("cascade"),
    check("credit_card_details_closing_day", sql`${t.closingDay} between 1 and 31`),
    check("credit_card_details_due_day", sql`${t.dueDay} between 1 and 31`),
    check("credit_card_details_limit", sql`${t.limitMinor} is null or ${t.limitMinor} >= 0`),
  ],
).enableRLS();

export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    kind: text("kind", { enum: CATEGORY_KINDS }).notNull(),
    name: text("name").notNull(),
    /** lucide icon name from the allowlist in src/features/categories/icons.ts. */
    icon: text("icon").notNull().default("tag"),
    color: text("color", { enum: COLOR_KEYS }).notNull().default("slate"),
    sortOrder: integer("sort_order").notNull().default(0),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("categories_household_idx").on(t.householdId, t.kind),
    uniqueIndex("categories_id_household_key").on(t.id, t.householdId),
    foreignKey({
      columns: [t.parentId, t.householdId],
      foreignColumns: [t.id, t.householdId],
      name: "categories_parent_fk",
    }).onDelete("cascade"),
    check("categories_kind_check", sql`${t.kind} in ('expense', 'income')`),
    check("categories_name_length", sql`char_length(${t.name}) between 1 and 40`),
    check("categories_icon_format", sql`${t.icon} ~ '^[a-z0-9-]{1,40}$'`),
    check("categories_color_format", sql`${t.color} ~ '^[a-z]{3,10}$'`),
    check("categories_not_own_parent", sql`${t.parentId} is null or ${t.parentId} <> ${t.id}`),
  ],
).enableRLS();

export const transactions = pgTable(
  "transactions",
  {
    /** Generated by the client so offline retries are idempotent. */
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    type: text("type", { enum: TRANSACTION_TYPES }).notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    accountId: uuid("account_id").notNull(),
    /** Destination account of a transfer. */
    toAccountId: uuid("to_account_id"),
    categoryId: uuid("category_id"),
    /** Calendar day in the household's time zone. */
    occurredOn: date("occurred_on", { mode: "string" }).notNull(),
    description: text("description"),
    notes: text("notes"),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    deletedBy: uuid("deleted_by").references(() => authUsers.id, { onDelete: "set null" }),
  },
  (t) => [
    index("transactions_household_date_idx").on(t.householdId, t.occurredOn.desc(), t.createdAt.desc()),
    index("transactions_account_idx").on(t.householdId, t.accountId),
    index("transactions_to_account_idx").on(t.householdId, t.toAccountId),
    index("transactions_category_idx").on(t.householdId, t.categoryId),
    uniqueIndex("transactions_id_household_key").on(t.id, t.householdId),
    foreignKey({
      columns: [t.accountId, t.householdId],
      foreignColumns: [accounts.id, accounts.householdId],
      name: "transactions_account_fk",
    }),
    foreignKey({
      columns: [t.toAccountId, t.householdId],
      foreignColumns: [accounts.id, accounts.householdId],
      name: "transactions_to_account_fk",
    }),
    foreignKey({
      columns: [t.categoryId, t.householdId],
      foreignColumns: [categories.id, categories.householdId],
      name: "transactions_category_fk",
    }),
    check("transactions_type_check", sql`${t.type} in ('expense', 'income', 'transfer')`),
    check("transactions_amount_positive", sql`${t.amountMinor} > 0 and ${t.amountMinor} < 100000000000000`),
    check(
      "transactions_transfer_shape",
      sql`(${t.type} = 'transfer' and ${t.toAccountId} is not null and ${t.toAccountId} <> ${t.accountId} and ${t.categoryId} is null)
        or (${t.type} <> 'transfer' and ${t.toAccountId} is null)`,
    ),
    check("transactions_description_length", sql`${t.description} is null or char_length(${t.description}) <= 120`),
    check("transactions_notes_length", sql`${t.notes} is null or char_length(${t.notes}) <= 2000`),
  ],
).enableRLS();

export const tags = pgTable(
  "tags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tags_household_name_key").on(t.householdId, sql`lower(${t.name})`),
    uniqueIndex("tags_id_household_key").on(t.id, t.householdId),
    check("tags_name_length", sql`char_length(${t.name}) between 1 and 30`),
  ],
).enableRLS();

export const transactionTags = pgTable(
  "transaction_tags",
  {
    transactionId: uuid("transaction_id").notNull(),
    tagId: uuid("tag_id").notNull(),
    householdId: uuid("household_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.transactionId, t.tagId] }),
    index("transaction_tags_tag_idx").on(t.tagId),
    foreignKey({
      columns: [t.transactionId, t.householdId],
      foreignColumns: [transactions.id, transactions.householdId],
      name: "transaction_tags_transaction_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.tagId, t.householdId],
      foreignColumns: [tags.id, tags.householdId],
      name: "transaction_tags_tag_fk",
    }).onDelete("cascade"),
  ],
).enableRLS();

/** Receipt files in the private `attachments` Storage bucket. */
export const attachments = pgTable(
  "attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull(),
    transactionId: uuid("transaction_id").notNull(),
    storagePath: text("storage_path").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("attachments_transaction_idx").on(t.transactionId),
    uniqueIndex("attachments_storage_path_key").on(t.storagePath),
    foreignKey({
      columns: [t.transactionId, t.householdId],
      foreignColumns: [transactions.id, transactions.householdId],
      name: "attachments_transaction_fk",
    }).onDelete("cascade"),
    check("attachments_size", sql`${t.sizeBytes} > 0 and ${t.sizeBytes} <= 10485760`),
    check("attachments_file_name_length", sql`char_length(${t.fileName}) between 1 and 200`),
  ],
).enableRLS();

/** Edit history of transactions, written by a trigger. */
export const transactionEvents = pgTable(
  "transaction_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull(),
    transactionId: uuid("transaction_id").notNull(),
    actorId: uuid("actor_id").references(() => authUsers.id, { onDelete: "set null" }),
    action: text("action", { enum: ["created", "updated", "deleted", "restored"] }).notNull(),
    /** For updates: { field: [before, after] } of the fields that changed. */
    changes: jsonb("changes").$type<Record<string, [unknown, unknown]>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("transaction_events_transaction_idx").on(t.transactionId, t.createdAt),
    foreignKey({
      columns: [t.transactionId, t.householdId],
      foreignColumns: [transactions.id, transactions.householdId],
      name: "transaction_events_transaction_fk",
    }).onDelete("cascade"),
  ],
).enableRLS();

export type Profile = typeof profiles.$inferSelect;
export type Household = typeof households.$inferSelect;
export type HouseholdMember = typeof householdMembers.$inferSelect;
export type Invite = typeof invites.$inferSelect;
export type AuditLogEntry = typeof auditLog.$inferSelect;
export type Account = typeof accounts.$inferSelect;
export type Category = typeof categories.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
export type Tag = typeof tags.$inferSelect;
export type Attachment = typeof attachments.$inferSelect;
export type TransactionEvent = typeof transactionEvents.$inferSelect;
