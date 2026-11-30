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
  /** Balance today (entries dated up to today). */
  balanceMinor: number;
  /** Including future-dated entries (installments): what a card's limit has really used. */
  committedMinor: number;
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
  committed_minor: string;
  archived_at: string | null;
  closing_day: number | null;
  due_day: number | null;
  limit_minor: string | null;
};

/**
 * Accounts with their balance today and their committed balance. Balances
 * come from `public.account_balances`, which also counts other members'
 * private entries (their amounts only).
 */
export async function listAccounts(claims: JwtClaims, householdId: string): Promise<AccountSummary[]> {
  const rows = await withRls(claims, (tx) =>
    tx.execute<Row>(sql`
      with b as (
        select * from public.account_balances(
          ${householdId},
          (select (now() at time zone h.timezone)::date from public.households h where h.id = ${householdId})
        )
      )
      select a.id, a.name, a.type, a.ownership, a.owner_user_id, a.color, a.archived_at,
             a.initial_balance_minor,
             coalesce(p.display_name, p.email) as owner_name,
             coalesce(b.balance_minor, a.initial_balance_minor) as balance_minor,
             coalesce(b.committed_minor, a.initial_balance_minor) as committed_minor,
             c.closing_day, c.due_day, c.limit_minor
      from public.accounts a
      left join b on b.account_id = a.id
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
    committedMinor: Number(r.committed_minor),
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
