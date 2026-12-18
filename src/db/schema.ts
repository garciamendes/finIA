import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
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
    /** AI features (natural-language entry, receipts, chat, summaries). Off means nothing is sent to the model. */
    aiEnabled: boolean("ai_enabled").notNull().default(true),
    /** Name of the voice assistant ("Ei Júnior…"); null means the app name (ADR-058). */
    assistantName: text("assistant_name"),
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
    check(
      "profiles_assistant_name_length",
      sql`${t.assistantName} is null or char_length(${t.assistantName}) between 1 and 30`,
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

/**
 * One-time recovery codes for two-step verification (TOTP), stored as SHA-256
 * hashes. Server-only like `rate_limits`: anon/authenticated have no grants.
 * A used code turns two-step verification off so the user can set it up again
 * (ADR-046).
 */
export const mfaRecoveryCodes = pgTable(
  "mfa_recovery_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("mfa_recovery_codes_user_hash_key").on(t.userId, t.codeHash)],
).enableRLS();

/**
 * Sessions that turned the app lock (Face ID) on, by Supabase session id. The
 * lock itself lives in a signed cookie on the device; this server-side row
 * keeps a session locked when that cookie is deleted (ADR-065). Server-only.
 */
export const appLockSessions = pgTable(
  "app_lock_sessions",
  {
    sessionId: uuid("session_id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("app_lock_sessions_user_idx").on(t.userId)],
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

// ---------------------------------------------------------------------------
// Money logic (Phase 4): recurring rules, installment plans, budgets, splits
// and settlements.
// ---------------------------------------------------------------------------

export const RECURRING_FREQUENCIES = ["weekly", "monthly", "yearly"] as const;
export const SPLIT_MODES = ["equal", "percentage", "fixed"] as const;
/** "payment": the debtor paid the creditor back. "debt": a debt registered directly (a loan, "you owe me"). */
export const SETTLEMENT_KINDS = ["payment", "debt"] as const;

/** Salary, rent, subscriptions: generates transactions on schedule (cron). */
export const recurringRules = pgTable(
  "recurring_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    type: text("type", { enum: TRANSACTION_TYPES }).notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    accountId: uuid("account_id").notNull(),
    toAccountId: uuid("to_account_id"),
    categoryId: uuid("category_id"),
    description: text("description"),
    isPrivate: boolean("is_private").notNull().default(false),
    frequency: text("frequency", { enum: RECURRING_FREQUENCIES }).notNull(),
    intervalCount: smallint("interval_count").notNull().default(1),
    startOn: date("start_on", { mode: "string" }).notNull(),
    endOn: date("end_on", { mode: "string" }),
    /** Each posted occurrence waits for "Did you receive it?" / "Did you pay it?" before it counts (ADR-059, ADR-061). Not for card rules. */
    confirmReceipt: boolean("confirm_receipt").notNull().default(true),
    /** Marked as a subscription when typed in (streaming, gym...): listed on Subscriptions from the first charge (ADR-062). */
    isSubscription: boolean("is_subscription").notNull().default(false),
    /** Occurrences already generated; the next one is occurrence number `generated_count`. */
    generatedCount: integer("generated_count").notNull().default(0),
    nextOn: date("next_on", { mode: "string" }),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    /** Deleted rules stop generating; past entries stay. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    /** Why the last generation failed (for example the account was archived). */
    lastError: text("last_error"),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("recurring_rules_due_idx").on(t.nextOn),
    index("recurring_rules_household_idx").on(t.householdId),
    uniqueIndex("recurring_rules_id_household_key").on(t.id, t.householdId),
    foreignKey({
      columns: [t.accountId, t.householdId],
      foreignColumns: [accounts.id, accounts.householdId],
      name: "recurring_rules_account_fk",
    }),
    foreignKey({
      columns: [t.toAccountId, t.householdId],
      foreignColumns: [accounts.id, accounts.householdId],
      name: "recurring_rules_to_account_fk",
    }),
    foreignKey({
      columns: [t.categoryId, t.householdId],
      foreignColumns: [categories.id, categories.householdId],
      name: "recurring_rules_category_fk",
    }),
    check("recurring_rules_type_check", sql`${t.type} in ('expense', 'income', 'transfer')`),
    check("recurring_rules_amount_positive", sql`${t.amountMinor} > 0 and ${t.amountMinor} < 100000000000000`),
    check(
      "recurring_rules_transfer_shape",
      sql`(${t.type} = 'transfer' and ${t.toAccountId} is not null and ${t.toAccountId} <> ${t.accountId} and ${t.categoryId} is null)
        or (${t.type} <> 'transfer' and ${t.toAccountId} is null)`,
    ),
    check("recurring_rules_frequency_check", sql`${t.frequency} in ('weekly', 'monthly', 'yearly')`),
    check("recurring_rules_interval", sql`${t.intervalCount} between 1 and 12`),
    check("recurring_rules_end_after_start", sql`${t.endOn} is null or ${t.endOn} >= ${t.startOn}`),
    check("recurring_rules_description_length", sql`${t.description} is null or char_length(${t.description}) <= 120`),
    check("recurring_rules_private_shape", sql`not ${t.isPrivate} or ${t.type} <> 'transfer'`),
  ],
).enableRLS();

/** A purchase split into monthly installments (parcelamento). */
export const installmentPlans = pgTable(
  "installment_plans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").notNull(),
    totalMinor: bigint("total_minor", { mode: "number" }).notNull(),
    installments: smallint("installments").notNull(),
    firstOn: date("first_on", { mode: "string" }).notNull(),
    description: text("description"),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("installment_plans_id_household_key").on(t.id, t.householdId),
    foreignKey({
      columns: [t.accountId, t.householdId],
      foreignColumns: [accounts.id, accounts.householdId],
      name: "installment_plans_account_fk",
    }),
    check("installment_plans_count", sql`${t.installments} between 2 and 24`),
    check("installment_plans_total", sql`${t.totalMinor} >= ${t.installments} and ${t.totalMinor} < 100000000000000`),
  ],
).enableRLS();

export const IMPORT_SOURCES = ["csv", "ofx", "bank"] as const;

/** One bank statement file imported into an account. Undo soft-deletes its entries. */
export const importBatches = pgTable(
  "import_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    accountId: uuid("account_id").notNull(),
    source: text("source", { enum: IMPORT_SOURCES }).notNull(),
    fileName: text("file_name").notNull(),
    importedCount: integer("imported_count").notNull().default(0),
    skippedCount: integer("skipped_count").notNull().default(0),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
  },
  (t) => [
    index("import_batches_household_idx").on(t.householdId, t.createdAt.desc()),
    uniqueIndex("import_batches_id_household_key").on(t.id, t.householdId),
    foreignKey({
      columns: [t.accountId, t.householdId],
      foreignColumns: [accounts.id, accounts.householdId],
      name: "import_batches_account_fk",
    }).onDelete("cascade"),
    check("import_batches_source_check", sql`${t.source} in ('csv', 'ofx', 'bank')`),
    check("import_batches_file_name_length", sql`char_length(${t.fileName}) between 1 and 200`),
    check("import_batches_counts", sql`${t.importedCount} >= 0 and ${t.skippedCount} >= 0`),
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
    /** "Only I see details": other members see it only inside totals. */
    isPrivate: boolean("is_private").notNull().default(false),
    /** Member who paid (defaults to the author); used by expense splits. */
    paidBy: uuid("paid_by").references(() => authUsers.id, { onDelete: "set null" }),
    /** Set when the expense is split; the shares are in `transaction_splits`. */
    splitMode: text("split_mode", { enum: SPLIT_MODES }),
    /** "Mark as paid": the day the bill was paid. Null = not marked. */
    paidOn: date("paid_on", { mode: "string" }),
    /** False when it was marked paid "outside the wallet": it then leaves account balances. */
    affectsBalance: boolean("affects_balance").notNull().default(true),
    /**
     * Scheduled entry not confirmed yet (ADR-059, ADR-061): income not received
     * or bill not paid. Left out of account balances and reports until someone
     * answers "Did you receive it?" / "Did you pay it?".
     */
    awaitingReceipt: boolean("awaiting_receipt").notNull().default(false),
    /** Credit card invoice (closing month, YYYY-MM-01). Set by a trigger for card purchases, by the app for payments. */
    invoiceMonth: date("invoice_month", { mode: "string" }),
    recurringRuleId: uuid("recurring_rule_id"),
    installmentPlanId: uuid("installment_plan_id"),
    installmentNumber: smallint("installment_number"),
    /** Statement import that created the entry. */
    importBatchId: uuid("import_batch_id"),
    /** Bank id of the entry (OFX FITID, or a hash of the CSV row) used to skip re-imports. */
    externalId: text("external_id"),
  },
  (t) => [
    check("transactions_affects_balance_paid", sql`${t.affectsBalance} or ${t.paidOn} is not null`),
    check(
      "transactions_awaiting_confirmation",
      sql`not ${t.awaitingReceipt} or (${t.type} <> 'transfer' and ${t.paidOn} is null)`,
    ),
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
    foreignKey({
      columns: [t.importBatchId, t.householdId],
      foreignColumns: [importBatches.id, importBatches.householdId],
      name: "transactions_import_batch_fk",
    }),
    index("transactions_external_id_idx")
      .on(t.accountId, t.externalId)
      .where(sql`${t.externalId} is not null`),
    check("transactions_external_id_length", sql`${t.externalId} is null or char_length(${t.externalId}) <= 100`),
    check("transactions_type_check", sql`${t.type} in ('expense', 'income', 'transfer')`),
    check("transactions_amount_positive", sql`${t.amountMinor} > 0 and ${t.amountMinor} < 100000000000000`),
    check(
      "transactions_transfer_shape",
      sql`(${t.type} = 'transfer' and ${t.toAccountId} is not null and ${t.toAccountId} <> ${t.accountId} and ${t.categoryId} is null)
        or (${t.type} <> 'transfer' and ${t.toAccountId} is null)`,
    ),
    check("transactions_description_length", sql`${t.description} is null or char_length(${t.description}) <= 120`),
    check("transactions_notes_length", sql`${t.notes} is null or char_length(${t.notes}) <= 2000`),
    index("transactions_invoice_idx").on(t.householdId, t.accountId, t.invoiceMonth),
    uniqueIndex("transactions_rule_occurrence_key").on(t.recurringRuleId, t.occurredOn),
    index("transactions_installment_plan_idx").on(t.installmentPlanId),
    foreignKey({
      columns: [t.recurringRuleId, t.householdId],
      foreignColumns: [recurringRules.id, recurringRules.householdId],
      name: "transactions_recurring_rule_fk",
    }),
    foreignKey({
      columns: [t.installmentPlanId, t.householdId],
      foreignColumns: [installmentPlans.id, installmentPlans.householdId],
      name: "transactions_installment_plan_fk",
    }),
    check(
      "transactions_split_mode_check",
      sql`${t.splitMode} is null or ${t.splitMode} in ('equal', 'percentage', 'fixed')`,
    ),
    check("transactions_split_shape", sql`${t.splitMode} is null or (${t.type} = 'expense' and not ${t.isPrivate})`),
    check("transactions_private_shape", sql`not ${t.isPrivate} or ${t.type} <> 'transfer'`),
    check("transactions_invoice_month_day", sql`${t.invoiceMonth} is null or extract(day from ${t.invoiceMonth}) = 1`),
    check(
      "transactions_installment_shape",
      sql`(${t.installmentPlanId} is null and ${t.installmentNumber} is null)
        or (${t.installmentPlanId} is not null and ${t.installmentNumber} between 1 and 24)`,
    ),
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

/** Each member's share of a split expense. Shares add up to the amount (checked at commit). */
export const transactionSplits = pgTable(
  "transaction_splits",
  {
    transactionId: uuid("transaction_id").notNull(),
    householdId: uuid("household_id").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    shareMinor: bigint("share_minor", { mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.transactionId, t.userId] }),
    index("transaction_splits_household_idx").on(t.householdId),
    foreignKey({
      columns: [t.transactionId, t.householdId],
      foreignColumns: [transactions.id, transactions.householdId],
      name: "transaction_splits_transaction_fk",
    }).onDelete("cascade"),
    check("transaction_splits_share", sql`${t.shareMinor} >= 0`),
  ],
).enableRLS();

/**
 * Running tab ("conta acumulada", ADR-057): small purchases noted during the
 * month on one expense, paid in one go. A trigger keeps the parent entry's
 * amount equal to the sum of its items.
 */
export const transactionItems = pgTable(
  "transaction_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transactionId: uuid("transaction_id").notNull(),
    householdId: uuid("household_id").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    /** Day of the purchase, in the household's time zone. */
    occurredOn: date("occurred_on", { mode: "string" }).notNull(),
    note: text("note"),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("transaction_items_transaction_idx").on(t.transactionId, t.occurredOn, t.createdAt),
    index("transaction_items_household_idx").on(t.householdId),
    foreignKey({
      columns: [t.transactionId, t.householdId],
      foreignColumns: [transactions.id, transactions.householdId],
      name: "transaction_items_transaction_fk",
    }).onDelete("cascade"),
    check("transaction_items_amount_positive", sql`${t.amountMinor} > 0 and ${t.amountMinor} < 100000000000000`),
    check("transaction_items_note_length", sql`char_length(${t.note}) <= 120`),
  ],
).enableRLS();

/** "Settle up": a member paying another member back. */
export const settlements = pgTable(
  "settlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    fromUserId: uuid("from_user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    toUserId: uuid("to_user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    /** Direction of a "debt" row: from_user_id owes to_user_id. A "payment" row reduces that debt. */
    kind: text("kind", { enum: SETTLEMENT_KINDS }).notNull().default("payment"),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    /** On a "payment": the registered debt it pays off ("mark as paid"). */
    settlesId: uuid("settles_id").references((): AnyPgColumn => settlements.id, { onDelete: "set null" }),
    settledOn: date("settled_on", { mode: "string" }).notNull(),
    note: text("note"),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("settlements_household_idx").on(t.householdId, t.settledOn),
    check("settlements_amount_positive", sql`${t.amountMinor} > 0 and ${t.amountMinor} < 100000000000000`),
    check("settlements_distinct_members", sql`${t.fromUserId} <> ${t.toUserId}`),
    check("settlements_note_length", sql`${t.note} is null or char_length(${t.note}) <= 120`),
    check("settlements_kind", sql`${t.kind} in ('payment', 'debt')`),
    check("settlements_settles_payment", sql`${t.settlesId} is null or ${t.kind} = 'payment'`),
    index("settlements_settles_idx").on(t.settlesId),
  ],
).enableRLS();

/** Proof of payment for a settlement (one file). Object path: <household>/settlements/<settlement>/<file>. */
export const settlementReceipts = pgTable(
  "settlement_receipts",
  {
    settlementId: uuid("settlement_id")
      .primaryKey()
      .references(() => settlements.id, { onDelete: "cascade" }),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    storagePath: text("storage_path").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("settlement_receipts_storage_path_key").on(t.storagePath),
    check("settlement_receipts_size", sql`${t.sizeBytes} > 0 and ${t.sizeBytes} <= 10485760`),
    check("settlement_receipts_file_name_length", sql`char_length(${t.fileName}) between 1 and 200`),
  ],
).enableRLS();

/**
 * Monthly budget per top-level category. A row applies from its month until
 * a later row for the same category (so budgets carry forward).
 */
export const budgets = pgTable(
  "budgets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").notNull(),
    month: date("month", { mode: "string" }).notNull(),
    /** 0 removes the budget from this month on. */
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    updatedBy: uuid("updated_by").references(() => authUsers.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("budgets_category_month_key").on(t.householdId, t.categoryId, t.month),
    foreignKey({
      columns: [t.categoryId, t.householdId],
      foreignColumns: [categories.id, categories.householdId],
      name: "budgets_category_fk",
    }).onDelete("cascade"),
    check("budgets_month_day", sql`extract(day from ${t.month}) = 1`),
    check("budgets_amount", sql`${t.amountMinor} >= 0 and ${t.amountMinor} < 100000000000000`),
  ],
).enableRLS();

/**
 * Savings goals ("caixinhas"). Progress is the sum of contributions; the money
 * itself stays in the household's accounts (optionally a linked savings account).
 */
export const goals = pgTable(
  "goals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    icon: text("icon").notNull().default("piggy-bank"),
    color: text("color", { enum: COLOR_KEYS }).notNull().default("indigo"),
    targetMinor: bigint("target_minor", { mode: "number" }).notNull(),
    targetDate: date("target_date", { mode: "string" }),
    /** Optional savings account where the money for this goal is kept. */
    accountId: uuid("account_id"),
    pausedAt: timestamp("paused_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    /** Set when contributions first reach the target (server-owned). */
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("goals_household_idx").on(t.householdId),
    uniqueIndex("goals_id_household_key").on(t.id, t.householdId),
    foreignKey({
      columns: [t.accountId, t.householdId],
      foreignColumns: [accounts.id, accounts.householdId],
      name: "goals_account_fk",
    }),
    check("goals_name_length", sql`char_length(${t.name}) between 1 and 60`),
    check("goals_icon_format", sql`${t.icon} ~ '^[a-z0-9-]{1,40}$'`),
    check("goals_color_format", sql`${t.color} ~ '^[a-z]{3,10}$'`),
    check("goals_target", sql`${t.targetMinor} > 0 and ${t.targetMinor} < 100000000000000`),
  ],
).enableRLS();

/** Money put into (positive) or taken out of (negative) a goal, per member. */
export const goalContributions = pgTable(
  "goal_contributions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    goalId: uuid("goal_id").notNull(),
    userId: uuid("user_id").references(() => authUsers.id, { onDelete: "set null" }),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    contributedOn: date("contributed_on", { mode: "string" }).notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("goal_contributions_goal_idx").on(t.goalId, t.contributedOn),
    foreignKey({
      columns: [t.goalId, t.householdId],
      foreignColumns: [goals.id, goals.householdId],
      name: "goal_contributions_goal_fk",
    }).onDelete("cascade"),
    check("goal_contributions_amount", sql`${t.amountMinor} <> 0 and abs(${t.amountMinor}) < 100000000000000`),
    check("goal_contributions_note_length", sql`${t.note} is null or char_length(${t.note}) <= 120`),
  ],
).enableRLS();

/** Learned "merchant → category" pairs used to suggest categories on import. */
export const merchantCategoryMap = pgTable(
  "merchant_category_map",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    /** Normalized merchant key (see src/features/import/merchant.ts). */
    merchant: text("merchant").notNull(),
    kind: text("kind", { enum: CATEGORY_KINDS }).notNull(),
    categoryId: uuid("category_id").notNull(),
    hits: integer("hits").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.householdId, t.merchant, t.kind] }),
    foreignKey({
      columns: [t.categoryId, t.householdId],
      foreignColumns: [categories.id, categories.householdId],
      name: "merchant_category_map_category_fk",
    }).onDelete("cascade"),
    check("merchant_category_map_kind_check", sql`${t.kind} in ('expense', 'income')`),
    check("merchant_category_map_merchant_length", sql`char_length(${t.merchant}) between 1 and 80`),
  ],
).enableRLS();

/** Web push endpoints, one per device/browser. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("push_subscriptions_endpoint_key").on(t.endpoint),
    index("push_subscriptions_user_idx").on(t.userId),
    check(
      "push_subscriptions_endpoint_format",
      sql`${t.endpoint} ~ '^https://' and char_length(${t.endpoint}) <= 1000`,
    ),
    check("push_subscriptions_keys_length", sql`char_length(${t.p256dh}) <= 200 and char_length(${t.auth}) <= 100`),
    check("push_subscriptions_user_agent_length", sql`${t.userAgent} is null or char_length(${t.userAgent}) <= 200`),
  ],
).enableRLS();

export const NOTIFICATION_KINDS = [
  "bills",
  "budgets",
  "invites",
  "goals",
  "weekly",
  "subscriptions",
  "incomes",
  "notices",
  "payments",
] as const;

/** Which push notifications a user wants. A missing row means all on. */
export const notificationPreferences = pgTable("notification_preferences", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => authUsers.id, { onDelete: "cascade" }),
  bills: boolean("bills").notNull().default(true),
  budgets: boolean("budgets").notNull().default(true),
  invites: boolean("invites").notNull().default(true),
  goals: boolean("goals").notNull().default(true),
  /** Monday summary of last week (spending, streak, challenges). */
  weekly: boolean("weekly").notNull().default(true),
  /** A detected subscription got more expensive (ADR-055). */
  subscriptions: boolean("subscriptions").notNull().default(true),
  /** "Did you receive it?" on the day an expected income is due (ADR-059). */
  incomes: boolean("incomes").notNull().default(true),
  /** "Did you pay it?" on the day a scheduled bill is due (ADR-061). */
  payments: boolean("payments").notNull().default(true),
  /** A household member sent this user a notice (ADR-060). */
  notices: boolean("notices").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

/** One row per notification sent, so retries and repeated events never notify twice. Server-only. */
export const notificationLog = pgTable(
  "notification_log",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.key] }), index("notification_log_created_idx").on(t.createdAt)],
).enableRLS();

/**
 * A short notice one member sends to another, or to everyone in the household
 * (ADR-060). One row per recipient; rows sent together share `batch_id`, so the
 * sender sees one item and each recipient has their own read state. Written
 * through RLS (sender = caller, recipient = a fellow member).
 */
export const householdNotices = pgTable(
  "household_notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    batchId: uuid("batch_id").notNull(),
    senderId: uuid("sender_id").references(() => authUsers.id, { onDelete: "set null" }),
    recipientId: uuid("recipient_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    /** Sent to every other member (shown as "para todos"). */
    toAll: boolean("to_all").notNull().default(false),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
    /** "Remind if not seen": when one more push goes out if the row is still unread (set by the database). */
    remindAt: timestamp("remind_at", { withTimezone: true }),
    /** When that reminder went out (or was skipped); a row is reminded at most once. */
    remindedAt: timestamp("reminded_at", { withTimezone: true }),
  },
  (t) => [
    index("household_notices_remind_idx")
      .on(t.remindAt)
      .where(sql`${t.remindAt} is not null and ${t.readAt} is null and ${t.remindedAt} is null`),
    index("household_notices_recipient_idx").on(t.recipientId, t.householdId, t.createdAt),
    index("household_notices_sender_idx").on(t.senderId, t.householdId, t.createdAt),
    index("household_notices_batch_idx").on(t.batchId),
    check("household_notices_body_length", sql`char_length(btrim(${t.body})) between 1 and 500`),
  ],
).enableRLS();

export const CHALLENGE_KINDS = ["no_category", "spend_less", "no_spend_days", "daily_log"] as const;

/**
 * A monthly household challenge (ADR-049). Progress and the result are derived
 * from entries when read; the row only stores what was picked.
 */
export const challenges = pgTable(
  "challenges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    /** First day of the month the challenge runs in. */
    month: date("month", { mode: "string" }).notNull(),
    kind: text("kind", { enum: CHALLENGE_KINDS }).notNull(),
    /** no_category: the expense category to stay away from (subcategories included). */
    categoryId: uuid("category_id"),
    /** no_spend_days: how many days without spending. */
    target: smallint("target"),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("challenges_household_month_kind_key").on(t.householdId, t.month, t.kind),
    foreignKey({
      columns: [t.categoryId, t.householdId],
      foreignColumns: [categories.id, categories.householdId],
      name: "challenges_category_fk",
    }).onDelete("cascade"),
    check("challenges_kind_check", sql`${t.kind} in ('no_category', 'spend_less', 'no_spend_days', 'daily_log')`),
    check("challenges_month_day", sql`extract(day from ${t.month}) = 1`),
    check(
      "challenges_kind_fields",
      sql`(${t.kind} = 'no_category') = (${t.categoryId} is not null) and (${t.kind} = 'no_spend_days') = (${t.target} is not null)`,
    ),
    check("challenges_target_range", sql`${t.target} is null or ${t.target} between 1 and 31`),
  ],
).enableRLS();

/**
 * "This is not a subscription": a detected subscription (by its key, see
 * src/features/subscriptions/detect.ts) a user hid from their own list and
 * alerts (ADR-055). Subscriptions themselves are derived from entries on read.
 */
export const subscriptionDismissals = pgTable(
  "subscription_dismissals",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.householdId, t.key] }),
    check("subscription_dismissals_key_length", sql`char_length(${t.key}) between 1 and 120`),
  ],
).enableRLS();

export const AI_FEATURES = ["entry", "receipt", "categorize", "summary", "chat", "explain"] as const;

/** Model tokens used per household, month and feature. Read by members; written by the server only. */
export const aiUsage = pgTable(
  "ai_usage",
  {
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    /** First day of the month (UTC). */
    month: date("month", { mode: "string" }).notNull(),
    feature: text("feature", { enum: AI_FEATURES }).notNull(),
    requests: integer("requests").notNull().default(0),
    inputTokens: bigint("input_tokens", { mode: "number" }).notNull().default(0),
    outputTokens: bigint("output_tokens", { mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.householdId, t.month, t.feature] }),
    check(
      "ai_usage_feature_check",
      sql`${t.feature} in ('entry', 'receipt', 'categorize', 'summary', 'chat', 'explain')`,
    ),
    check("ai_usage_month_day", sql`extract(day from ${t.month}) = 1`),
    check("ai_usage_counts", sql`${t.requests} >= 0 and ${t.inputTokens} >= 0 and ${t.outputTokens} >= 0`),
  ],
).enableRLS();

// ---------------------------------------------------------------------------
// Net worth: investments tracked by hand (no market data feed).
// ---------------------------------------------------------------------------

export const INVESTMENT_KINDS = [
  "fixed_income",
  "stocks",
  "funds",
  "crypto",
  "pension",
  "real_estate",
  "other",
] as const;

/**
 * An investment the household keeps track of by hand. Its value is the latest
 * entry's `value_minor`; owned like accounts (shared or one member's).
 */
export const investments = pgTable(
  "investments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind", { enum: INVESTMENT_KINDS }).notNull(),
    ownership: text("ownership", { enum: ACCOUNT_OWNERSHIP }).notNull().default("shared"),
    /** Set only for personal investments: the member who owns it. */
    ownerUserId: uuid("owner_user_id").references(() => authUsers.id, { onDelete: "set null" }),
    color: text("color", { enum: COLOR_KEYS }).notNull().default("teal"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("investments_household_idx").on(t.householdId),
    uniqueIndex("investments_id_household_key").on(t.id, t.householdId),
    check("investments_name_length", sql`char_length(${t.name}) between 1 and 60`),
    check(
      "investments_kind_check",
      sql`${t.kind} in ('fixed_income', 'stocks', 'funds', 'crypto', 'pension', 'real_estate', 'other')`,
    ),
    check("investments_ownership_check", sql`${t.ownership} in ('shared', 'personal')`),
    check(
      "investments_personal_owner",
      sql`(${t.ownership} = 'shared' and ${t.ownerUserId} is null) or ${t.ownership} = 'personal'`,
    ),
    check("investments_color_format", sql`${t.color} ~ '^[a-z]{3,10}$'`),
  ],
).enableRLS();

/**
 * A dated update of an investment: what it is worth on that day, and how much
 * money was put in (positive) or taken out (negative) since the last update.
 */
export const investmentEntries = pgTable(
  "investment_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    investmentId: uuid("investment_id").notNull(),
    enteredOn: date("entered_on", { mode: "string" }).notNull(),
    valueMinor: bigint("value_minor", { mode: "number" }).notNull(),
    contributedMinor: bigint("contributed_minor", { mode: "number" }).notNull().default(0),
    note: text("note"),
    createdBy: uuid("created_by").references(() => authUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("investment_entries_investment_idx").on(t.investmentId, t.enteredOn),
    foreignKey({
      columns: [t.investmentId, t.householdId],
      foreignColumns: [investments.id, investments.householdId],
      name: "investment_entries_investment_fk",
    }).onDelete("cascade"),
    check("investment_entries_value", sql`${t.valueMinor} >= 0 and ${t.valueMinor} < 100000000000000`),
    check("investment_entries_contributed", sql`abs(${t.contributedMinor}) < 100000000000000`),
    check("investment_entries_note_length", sql`${t.note} is null or char_length(${t.note}) <= 120`),
  ],
).enableRLS();

export const BANK_PROVIDERS = ["pluggy"] as const;

/**
 * A member's own Open Finance credentials (ADR-056). Personal: only the member
 * who saved them can see or use them. The secret is encrypted by the app
 * (AES-256-GCM with BANK_SYNC_KEY) before it reaches the database.
 */
export const bankConnections = pgTable(
  "bank_connections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: BANK_PROVIDERS }).notNull().default("pluggy"),
    clientId: text("client_id").notNull(),
    clientSecretEnc: text("client_secret_enc").notNull(),
    /** Connections (one per bank) the member authorized, e.g. Meu Pluggy item ids. */
    itemIds: text("item_ids")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Import new bank lines every day without a review step. */
    autoImport: boolean("auto_import").notNull().default(false),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bank_connections_household_user_key").on(t.householdId, t.userId),
    uniqueIndex("bank_connections_id_household_key").on(t.id, t.householdId),
    check("bank_connections_provider_check", sql`${t.provider} in ('pluggy')`),
    check("bank_connections_client_id_length", sql`char_length(${t.clientId}) between 1 and 200`),
    check("bank_connections_secret_length", sql`char_length(${t.clientSecretEnc}) between 1 and 1000`),
    check("bank_connections_items", sql`cardinality(${t.itemIds}) <= 10`),
    check("bank_connections_error_length", sql`${t.lastError} is null or char_length(${t.lastError}) <= 200`),
  ],
).enableRLS();

/** Which bank account feeds which ByeMoney account. */
export const bankAccountLinks = pgTable(
  "bank_account_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id").notNull(),
    connectionId: uuid("connection_id").notNull(),
    /** The account id at the provider. */
    providerAccountId: text("provider_account_id").notNull(),
    accountId: uuid("account_id").notNull(),
    /** Bank name and account shown in the app, e.g. "Nubank · Cartão". */
    label: text("label").notNull(),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    /**
     * Last balance the bank reported, in minor units (ADR-063). For cards it is
     * the used limit as a negative number. Written only by `public.apply_bank_balance`.
     */
    bankBalanceMinor: bigint("bank_balance_minor", { mode: "number" }),
    bankBalanceAt: timestamp("bank_balance_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("bank_account_links_provider_key").on(t.connectionId, t.providerAccountId),
    uniqueIndex("bank_account_links_account_key").on(t.connectionId, t.accountId),
    foreignKey({
      columns: [t.connectionId, t.householdId],
      foreignColumns: [bankConnections.id, bankConnections.householdId],
      name: "bank_account_links_connection_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.accountId, t.householdId],
      foreignColumns: [accounts.id, accounts.householdId],
      name: "bank_account_links_account_fk",
    }).onDelete("cascade"),
    check("bank_account_links_provider_length", sql`char_length(${t.providerAccountId}) between 1 and 100`),
    check("bank_account_links_label_length", sql`char_length(${t.label}) between 1 and 120`),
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
export type RecurringRule = typeof recurringRules.$inferSelect;
export type InstallmentPlan = typeof installmentPlans.$inferSelect;
export type TransactionSplit = typeof transactionSplits.$inferSelect;
export type SettlementRow = typeof settlements.$inferSelect;
export type Budget = typeof budgets.$inferSelect;
export type Goal = typeof goals.$inferSelect;
export type GoalContribution = typeof goalContributions.$inferSelect;
export type ImportBatch = typeof importBatches.$inferSelect;
export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type NotificationPreferences = typeof notificationPreferences.$inferSelect;
export type Challenge = typeof challenges.$inferSelect;
export type Investment = typeof investments.$inferSelect;
export type InvestmentEntry = typeof investmentEntries.$inferSelect;
export type BankConnection = typeof bankConnections.$inferSelect;
export type BankAccountLink = typeof bankAccountLinks.$inferSelect;

/**
 * Personal key for voice commands from outside the app (Siri Shortcut,
 * ADR-058). One per member and household; only its SHA-256 hash is stored.
 */
export const voiceTokens = pgTable(
  "voice_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    householdId: uuid("household_id")
      .notNull()
      .references(() => households.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("voice_tokens_household_user_key").on(t.householdId, t.userId),
    uniqueIndex("voice_tokens_token_hash_key").on(t.tokenHash),
    check("voice_tokens_token_hash_length", sql`char_length(${t.tokenHash}) = 64`),
  ],
).enableRLS();

/**
 * Audit trail of everything that happens in the app (ADR-066): sign-ins,
 * security changes, API calls, and every row written in user tables (by a
 * trigger). Values of sensitive fields are never stored: they are replaced
 * by a marker, and `sensitive` / `sensitive_fields` say which ones were
 * there. Written only by the server and by SECURITY DEFINER triggers;
 * members read their own events, owners read their household's.
 */
export const eventLog = pgTable(
  "event_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    category: text("category").notNull(),
    action: text("action").notNull(),
    outcome: text("outcome").notNull().default("success"),
    // No foreign keys: events outlive the people and households they mention,
    // and rows written while a household is being deleted must not fail it.
    actorId: uuid("actor_id"),
    householdId: uuid("household_id"),
    targetTable: text("target_table"),
    targetId: text("target_id"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    sensitive: boolean("sensitive").notNull().default(false),
    sensitiveFields: text("sensitive_fields")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [
    index("event_log_actor_idx").on(t.actorId, t.occurredAt),
    index("event_log_household_idx").on(t.householdId, t.occurredAt),
    index("event_log_occurred_idx").on(t.occurredAt),
    check("event_log_category", sql`${t.category} in ('auth', 'security', 'data', 'api', 'system')`),
    check("event_log_outcome", sql`${t.outcome} in ('success', 'failure', 'denied')`),
  ],
).enableRLS();
