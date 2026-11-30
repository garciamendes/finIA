import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import type { ACCOUNT_OWNERSHIP, ACCOUNT_TYPES, COLOR_KEYS } from "@/db/schema";

export type AccountSummary = {
  id: string;
  name: string;
  type: (typeof ACCOUNT_TYPES)[number];
  ownership: (typeof ACCOUNT_OWNERSHIP)[number];
  ownerUserId: string | null;
  ownerName: string | null;
  color: (typeof COLOR_KEYS)[number];
  initialBalanceMinor: number;
  balanceMinor: number;
  archived: boolean;
  creditCard: { closingDay: number; dueDay: number; limitMinor: number | null } | null;
};

type Row = {
  id: string;
  name: string;
  type: AccountSummary["type"];
  ownership: AccountSummary["ownership"];
  owner_user_id: string | null;
  owner_name: string | null;
  color: AccountSummary["color"];
  initial_balance_minor: string;
  balance_minor: string;
  archived_at: string | null;
  closing_day: number | null;
  due_day: number | null;
  limit_minor: string | null;
};

/**
 * Accounts with their current balance: initial balance + income − expenses
 * − transfers out + transfers in (soft-deleted transactions excluded).
 */
export async function listAccounts(claims: JwtClaims, householdId: string): Promise<AccountSummary[]> {
  const rows = await withRls(claims, (tx) =>
    tx.execute<Row>(sql`
      select a.id, a.name, a.type, a.ownership, a.owner_user_id, a.color, a.archived_at,
             a.initial_balance_minor,
             coalesce(p.display_name, p.email) as owner_name,
             a.initial_balance_minor + coalesce((
               select sum(case
                 when t.account_id = a.id and t.type = 'income' then t.amount_minor
                 when t.account_id = a.id then -t.amount_minor
                 else t.amount_minor end)
               from public.transactions t
               where t.household_id = a.household_id and t.deleted_at is null
                 and (t.account_id = a.id or t.to_account_id = a.id)
             ), 0) as balance_minor,
             c.closing_day, c.due_day, c.limit_minor
      from public.accounts a
      left join public.profiles p on p.id = a.owner_user_id
      left join public.credit_card_details c on c.account_id = a.id
      where a.household_id = ${householdId}
      order by a.archived_at nulls first, a.ownership desc, a.created_at
    `),
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type,
    ownership: r.ownership,
    ownerUserId: r.owner_user_id,
    ownerName: r.owner_name,
    color: r.color,
    initialBalanceMinor: Number(r.initial_balance_minor),
    balanceMinor: Number(r.balance_minor),
    archived: r.archived_at !== null,
    creditCard:
      r.closing_day !== null && r.due_day !== null
        ? {
            closingDay: r.closing_day,
            dueDay: r.due_day,
            limitMinor: r.limit_minor === null ? null : Number(r.limit_minor),
          }
        : null,
  }));
}

/** Accounts the user may post to: active, shared or their own personal ones. */
export function usableAccounts(accounts: AccountSummary[], userId: string) {
  return accounts.filter((a) => !a.archived && (a.ownership === "shared" || a.ownerUserId === userId));
}
