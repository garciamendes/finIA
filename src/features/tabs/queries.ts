import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import type { COLOR_KEYS } from "@/db/schema";

export type TabItem = {
  id: string;
  amountMinor: number;
  occurredOn: string;
  note: string | null;
  createdByName: string | null;
};

export type Tab = {
  /** The expense entry the tab lives on. */
  id: string;
  name: string | null;
  totalMinor: number;
  /** Due day: the entry's date. */
  dueOn: string;
  paidOn: string | null;
  affectsBalance: boolean;
  awaitingReceipt: boolean;
  isPrivate: boolean;
  createdBy: string | null;
  account: { id: string; name: string; isCard: boolean };
  category: { id: string; name: string; icon: string; color: (typeof COLOR_KEYS)[number] } | null;
  /** Newest first. */
  items: TabItem[];
};

type Row = {
  id: string;
  description: string | null;
  amount_minor: string;
  occurred_on: string;
  paid_on: string | null;
  affects_balance: boolean;
  awaiting_receipt: boolean;
  is_private: boolean;
  created_by: string | null;
  account_id: string;
  account_name: string;
  account_type: string;
  category_id: string | null;
  category_name: string | null;
  category_icon: string | null;
  category_color: (typeof COLOR_KEYS)[number] | null;
  items: {
    id: string;
    amount_minor: number;
    occurred_on: string;
    note: string | null;
    created_by_name: string | null;
  }[];
};

function toTab(r: Row): Tab {
  return {
    id: r.id,
    name: r.description,
    totalMinor: Number(r.amount_minor),
    dueOn: r.occurred_on,
    paidOn: r.paid_on,
    affectsBalance: r.affects_balance,
    awaitingReceipt: r.awaiting_receipt,
    isPrivate: r.is_private,
    createdBy: r.created_by,
    account: { id: r.account_id, name: r.account_name, isCard: r.account_type === "credit_card" },
    category:
      r.category_id && r.category_name
        ? {
            id: r.category_id,
            name: r.category_name,
            icon: r.category_icon ?? "tag",
            color: r.category_color ?? "slate",
          }
        : null,
    items: r.items.map((i) => ({
      id: i.id,
      amountMinor: Number(i.amount_minor),
      occurredOn: i.occurred_on,
      note: i.note,
      createdByName: i.created_by_name,
    })),
  };
}

function tabsQuery(where: ReturnType<typeof sql>) {
  return sql`
    select t.id, t.description, t.amount_minor, t.occurred_on::text as occurred_on, t.paid_on::text as paid_on,
           t.affects_balance, t.awaiting_receipt, t.is_private, t.created_by,
           a.id as account_id, a.name as account_name, a.type as account_type,
           c.id as category_id, c.name as category_name, c.icon as category_icon, c.color as category_color,
           (select json_agg(json_build_object(
                     'id', i.id, 'amount_minor', i.amount_minor, 'occurred_on', i.occurred_on,
                     'note', i.note, 'created_by_name', coalesce(p.display_name, p.email))
                   order by i.occurred_on desc, i.created_at desc)
              from public.transaction_items i
              left join public.profiles p on p.id = i.created_by
             where i.transaction_id = t.id) as items
    from public.transactions t
    join public.accounts a on a.id = t.account_id
    left join public.categories c on c.id = t.category_id
    where t.deleted_at is null
      and exists (select 1 from public.transaction_items i where i.transaction_id = t.id)
      and ${where}`;
}

/**
 * Open tabs (not paid yet), soonest due first, and tabs paid on or after
 * `paidSince`, newest first. Other members' private tabs stay out (RLS).
 */
export async function listTabs(
  claims: JwtClaims,
  householdId: string,
  paidSince: string,
): Promise<{ open: Tab[]; paid: Tab[] }> {
  const rows = await withRls(claims, (tx) =>
    tx.execute<Row>(
      sql`${tabsQuery(sql`t.household_id = ${householdId} and (t.paid_on is null or t.paid_on >= ${paidSince})`)}
          order by t.occurred_on, t.created_at`,
    ),
  );
  const tabs = rows.map(toTab);
  return {
    open: tabs.filter((tab) => !tab.paidOn),
    paid: tabs.filter((tab) => tab.paidOn).sort((a, b) => (b.paidOn ?? "").localeCompare(a.paidOn ?? "")),
  };
}

/** The tab on one entry, or null when the entry has no purchases noted. */
export async function getTab(claims: JwtClaims, transactionId: string): Promise<Tab | null> {
  const [row] = await withRls(claims, (tx) => tx.execute<Row>(tabsQuery(sql`t.id = ${transactionId}`)));
  return row ? toTab(row) : null;
}
