import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import type { ACCOUNT_OWNERSHIP, COLOR_KEYS, INVESTMENT_KINDS } from "@/db/schema";
import {
  historyDays,
  investmentPerformance,
  netWorthSeries,
  type InvestmentEntryLite,
  type InvestmentPerformance,
  type NetWorthPoint,
} from "./networth";

export type InvestmentSummary = InvestmentPerformance & {
  id: string;
  name: string;
  kind: (typeof INVESTMENT_KINDS)[number];
  ownership: (typeof ACCOUNT_OWNERSHIP)[number];
  ownerUserId: string | null;
  ownerName: string | null;
  color: (typeof COLOR_KEYS)[number];
  archived: boolean;
};

export type InvestmentEntryRow = InvestmentEntryLite & {
  id: string;
  note: string | null;
  createdBy: string | null;
  createdByName: string | null;
};

type InvestmentRow = {
  id: string;
  name: string;
  kind: InvestmentSummary["kind"];
  ownership: InvestmentSummary["ownership"];
  owner_user_id: string | null;
  owner_name: string | null;
  color: InvestmentSummary["color"];
  archived_at: string | null;
};

type EntryRow = {
  id: string;
  investment_id: string;
  entered_on: string;
  created_at: string;
  value_minor: string;
  contributed_minor: string;
  note: string | null;
  created_by: string | null;
  created_by_name: string | null;
};

function toEntry(r: EntryRow): InvestmentEntryRow {
  return {
    id: r.id,
    investmentId: r.investment_id,
    enteredOn: r.entered_on,
    createdAt: r.created_at,
    valueMinor: Number(r.value_minor),
    contributedMinor: Number(r.contributed_minor),
    note: r.note,
    createdBy: r.created_by,
    createdByName: r.created_by_name,
  };
}

/** Investments with their latest value and gain; `id` narrows to one. Newest updates first in `entries`. */
export async function listInvestments(
  claims: JwtClaims,
  householdId: string,
  id?: string,
): Promise<Array<InvestmentSummary & { entries: InvestmentEntryRow[] }>> {
  const [rows, entryRows] = await withRls(claims, (tx) =>
    Promise.all([
      tx.execute<InvestmentRow>(sql`
        select i.id, i.name, i.kind, i.ownership, i.owner_user_id, i.color, i.archived_at::text as archived_at,
               coalesce(p.display_name, p.email) as owner_name
        from public.investments i
        left join public.profiles p on p.id = i.owner_user_id
        where i.household_id = ${householdId} ${id ? sql`and i.id = ${id}` : sql``}
        order by i.archived_at nulls first, i.created_at`),
      tx.execute<EntryRow>(sql`
        select e.id, e.investment_id, e.entered_on::text as entered_on, e.created_at::text as created_at,
               e.value_minor, e.contributed_minor, e.note, e.created_by,
               coalesce(p.display_name, p.email) as created_by_name
        from public.investment_entries e
        left join public.profiles p on p.id = e.created_by
        where e.household_id = ${householdId} ${id ? sql`and e.investment_id = ${id}` : sql``}
        order by e.entered_on desc, e.created_at desc`),
    ]),
  );
  const entries = entryRows.map(toEntry);
  return rows.map((r) => {
    const own = entries.filter((e) => e.investmentId === r.id);
    return {
      id: r.id,
      name: r.name,
      kind: r.kind,
      ownership: r.ownership,
      ownerUserId: r.owner_user_id,
      ownerName: r.owner_name,
      color: r.color,
      archived: r.archived_at !== null,
      ...investmentPerformance(own),
      entries: own,
    };
  });
}

/**
 * Net worth at the end of each of the last `months` months (the last point is
 * today): active accounts from `account_balances` plus active investments.
 */
export async function netWorthHistory(
  claims: JwtClaims,
  householdId: string,
  today: string,
  months = 12,
): Promise<NetWorthPoint[]> {
  const days = historyDays(today, months);
  const [balances, entries, start] = await withRls(claims, (tx) =>
    Promise.all([
      tx.execute<{ day: string; account_id: string; balance_minor: string }>(sql`
        select d.day::text as day, b.account_id, b.balance_minor
        from unnest(${`{${days.join(",")}}`}::date[]) as d(day)
        cross join lateral public.account_balances(${householdId}, d.day) b
        join public.accounts a on a.id = b.account_id and a.archived_at is null`),
      tx.execute<EntryRow>(sql`
        select e.id, e.investment_id, e.entered_on::text as entered_on, e.created_at::text as created_at,
               e.value_minor, e.contributed_minor, e.note, e.created_by, null as created_by_name
        from public.investment_entries e
        join public.investments i on i.id = e.investment_id and i.archived_at is null
        where e.household_id = ${householdId} and e.entered_on <= ${today}::date`),
      tx.execute<{ since: string | null }>(sql`
        select least(
          (select min(occurred_on) from public.transactions where household_id = ${householdId} and deleted_at is null),
          (select min(entered_on) from public.investment_entries where household_id = ${householdId}),
          (select min((a.created_at at time zone h.timezone)::date) from public.accounts a
             join public.households h on h.id = a.household_id where a.household_id = ${householdId})
        )::text as since`),
    ]),
  );
  return netWorthSeries(
    days,
    balances.map((b) => ({ day: b.day, accountId: b.account_id, balanceMinor: Number(b.balance_minor) })),
    entries.map(toEntry),
    start[0]?.since ?? null,
  );
}
