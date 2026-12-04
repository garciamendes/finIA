import "server-only";
import { sql } from "drizzle-orm";
import type { Tx } from "@/lib/actions/as-user";

export type ExportRow = {
  occurred_on: string;
  type: "expense" | "income" | "transfer";
  amount_minor: string;
  account: string;
  to_account: string | null;
  category: string | null;
  description: string | null;
  notes: string | null;
  tags: string | null;
  author: string | null;
  installment: string | null;
};

/**
 * Entries the user can see (RLS: other members' private entries are left
 * out entirely), oldest first. Runs inside the caller's RLS transaction.
 */
export async function exportTransactions(tx: Tx, householdId: string, from: string | null, to: string | null) {
  return tx.execute<ExportRow>(sql`
    select t.occurred_on::text as occurred_on, t.type, t.amount_minor::text as amount_minor,
           a.name as account, ta.name as to_account,
           case when pc.id is not null then pc.name || ' › ' || c.name else c.name end as category,
           t.description, t.notes,
           (select string_agg(g.name, ', ' order by g.name)
              from public.transaction_tags tt join public.tags g on g.id = tt.tag_id
              where tt.transaction_id = t.id) as tags,
           coalesce(p.display_name, p.email) as author,
           case when t.installment_plan_id is not null
             then t.installment_number || '/' || ip.installments end as installment
    from public.transactions t
    join public.accounts a on a.id = t.account_id
    left join public.accounts ta on ta.id = t.to_account_id
    left join public.categories c on c.id = t.category_id
    left join public.categories pc on pc.id = c.parent_id
    left join public.profiles p on p.id = t.created_by
    left join public.installment_plans ip on ip.id = t.installment_plan_id
    where t.household_id = ${householdId} and t.deleted_at is null
      and (${from}::date is null or t.occurred_on >= ${from}::date)
      and (${to}::date is null or t.occurred_on <= ${to}::date)
    order by t.occurred_on, t.created_at
  `);
}

export const BACKUP_FORMAT = "byemoney-backup";
export const BACKUP_VERSION = 1;

/** Household tables in a backup, in restore order. All have `household_id`. */
export const BACKUP_TABLES = [
  "accounts",
  "credit_card_details",
  "categories",
  "tags",
  "recurring_rules",
  "installment_plans",
  "import_batches",
  "transactions",
  "transaction_tags",
  "transaction_splits",
  "attachments",
  "settlements",
  "settlement_receipts",
  "budgets",
  "goals",
  "goal_contributions",
  "investments",
  "investment_entries",
  "merchant_category_map",
] as const;

/** Every household row the owner can see, table by table, as JSON. */
export async function backupTables(tx: Tx, householdId: string) {
  const out: Record<string, unknown[]> = {};
  for (const table of BACKUP_TABLES) {
    const rows = await tx.execute<{ data: unknown[] | null }>(
      sql`select coalesce(json_agg(to_jsonb(x)), '[]'::json) as data from ${sql.raw(`public.${table}`)} x where x.household_id = ${householdId}`,
    );
    out[table] = rows[0]?.data ?? [];
  }
  return out;
}
