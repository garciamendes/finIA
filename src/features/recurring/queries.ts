import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import type { COLOR_KEYS, RECURRING_FREQUENCIES, TRANSACTION_TYPES } from "@/db/schema";
import { dueDate, invoicePeriod, invoiceStatus } from "@/features/cards/invoice";
import { addDays, addMonths, monthStart } from "@/lib/dates";
import { occurrencesUntil } from "./schedule";

export type RuleSummary = {
  id: string;
  type: (typeof TRANSACTION_TYPES)[number];
  amountMinor: number;
  description: string | null;
  isPrivate: boolean;
  /** Income: each occurrence waits for "Did you receive it?" (ADR-059). */
  confirmReceipt: boolean;
  /** Marked as a subscription (ADR-062). */
  isSubscription: boolean;
  frequency: (typeof RECURRING_FREQUENCIES)[number];
  intervalCount: number;
  startOn: string;
  endOn: string | null;
  nextOn: string | null;
  generatedCount: number;
  paused: boolean;
  lastError: string | null;
  account: { id: string; name: string };
  toAccount: { id: string; name: string } | null;
  category: { id: string; name: string; icon: string; color: (typeof COLOR_KEYS)[number] } | null;
  createdBy: string | null;
  createdByName: string | null;
};

type RuleRow = {
  id: string;
  type: RuleSummary["type"];
  amount_minor: string;
  description: string | null;
  is_private: boolean;
  confirm_receipt: boolean;
  is_subscription: boolean;
  frequency: RuleSummary["frequency"];
  interval_count: number;
  start_on: string;
  end_on: string | null;
  next_on: string | null;
  generated_count: number;
  paused_at: string | null;
  last_error: string | null;
  account_id: string;
  account_name: string;
  to_account_id: string | null;
  to_account_name: string | null;
  category_id: string | null;
  category_name: string | null;
  category_icon: string | null;
  category_color: (typeof COLOR_KEYS)[number];
  created_by: string | null;
  created_by_name: string | null;
};

export async function listRules(claims: JwtClaims, householdId: string, id?: string): Promise<RuleSummary[]> {
  const rows = await withRls(claims, (tx) =>
    tx.execute<RuleRow>(sql`
      select r.id, r.type, r.amount_minor, r.description, r.is_private, r.confirm_receipt, r.is_subscription, r.frequency, r.interval_count,
             r.start_on::text as start_on, r.end_on::text as end_on, r.next_on::text as next_on, r.generated_count,
             r.paused_at::text as paused_at, r.last_error,
             a.id as account_id, a.name as account_name, ta.id as to_account_id, ta.name as to_account_name,
             c.id as category_id, c.name as category_name, c.icon as category_icon, c.color as category_color,
             r.created_by, coalesce(p.display_name, p.email) as created_by_name
      from public.recurring_rules r
      join public.accounts a on a.id = r.account_id
      left join public.accounts ta on ta.id = r.to_account_id
      left join public.categories c on c.id = r.category_id
      left join public.profiles p on p.id = r.created_by
      where r.household_id = ${householdId} and r.deleted_at is null ${id ? sql`and r.id = ${id}` : sql``}
      order by (r.next_on is null), r.next_on, r.created_at
    `),
  );
  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    amountMinor: Number(r.amount_minor),
    description: r.description,
    isPrivate: r.is_private,
    confirmReceipt: r.confirm_receipt,
    isSubscription: r.is_subscription,
    frequency: r.frequency,
    intervalCount: r.interval_count,
    startOn: r.start_on,
    endOn: r.end_on,
    nextOn: r.next_on,
    generatedCount: r.generated_count,
    paused: r.paused_at !== null,
    lastError: r.last_error,
    account: { id: r.account_id, name: r.account_name },
    toAccount: r.to_account_id ? { id: r.to_account_id, name: r.to_account_name ?? "" } : null,
    category: r.category_id
      ? { id: r.category_id, name: r.category_name ?? "", icon: r.category_icon ?? "tag", color: r.category_color }
      : null,
    createdBy: r.created_by,
    createdByName: r.created_by_name,
  }));
}

export type UpcomingBill =
  | {
      kind: "rule";
      key: string;
      ruleId: string;
      dueOn: string;
      type: RuleSummary["type"];
      amountMinor: number;
      title: string | null;
      category: RuleSummary["category"];
      accountName: string;
      frequency: RuleSummary["frequency"];
      intervalCount: number;
      startOn: string;
    }
  | {
      kind: "invoice";
      key: string;
      accountId: string;
      accountName: string;
      month: string;
      dueOn: string;
      /** Purchases until the day before still land on this invoice. */
      closesOn: string;
      amountMinor: number;
      overdue: boolean;
    };

/**
 * What is coming in the next `days` days: occurrences of active rules and
 * card invoices that are due (or overdue) and not fully paid.
 */
export async function upcomingBills(
  claims: JwtClaims,
  householdId: string,
  today: string,
  days = 30,
): Promise<UpcomingBill[]> {
  const until = addDays(today, days);
  const [rules, cards] = await Promise.all([
    listRules(claims, householdId),
    withRls(claims, (tx) =>
      tx.execute<{
        id: string;
        name: string;
        closing_day: number;
        due_day: number;
        invoice_month: string;
        charges_minor: string;
        refunds_minor: string;
        payments_minor: string;
      }>(sql`
        select a.id, a.name, d.closing_day, d.due_day, i.invoice_month::text as invoice_month,
               i.charges_minor, i.refunds_minor, i.payments_minor
        from public.accounts a
        join public.credit_card_details d on d.account_id = a.id
        cross join lateral public.invoice_totals(
          ${householdId}, a.id, ${addMonths(monthStart(today), -3)}::date, ${addMonths(monthStart(today), 2)}::date
        ) i
        where a.household_id = ${householdId} and a.archived_at is null
      `),
    ),
  ]);

  const bills: UpcomingBill[] = [];
  for (const rule of rules) {
    if (rule.paused || !rule.nextOn) continue;
    for (const day of occurrencesUntil(rule, rule.generatedCount, until, 10)) {
      bills.push({
        kind: "rule",
        key: `${rule.id}:${day}`,
        ruleId: rule.id,
        dueOn: day,
        type: rule.type,
        amountMinor: rule.amountMinor,
        title: rule.description,
        category: rule.category,
        accountName: rule.account.name,
        frequency: rule.frequency,
        intervalCount: rule.intervalCount,
        startOn: rule.startOn,
      });
    }
  }
  for (const c of cards) {
    const period = invoicePeriod(c.invoice_month, c.closing_day, c.due_day);
    const total = Number(c.charges_minor) - Number(c.refunds_minor);
    const remaining = total - Number(c.payments_minor);
    const status = invoiceStatus({ today, period, total, paid: Number(c.payments_minor) });
    if (remaining <= 0 || status === "paid" || period.dueOn > until) continue;
    // Open invoices are shown too when they fall due inside the window.
    bills.push({
      kind: "invoice",
      key: `${c.id}:${c.invoice_month}`,
      accountId: c.id,
      accountName: c.name,
      month: c.invoice_month,
      dueOn: dueDate(c.invoice_month, c.closing_day, c.due_day),
      closesOn: period.closesOn,
      amountMinor: remaining,
      overdue: status === "overdue",
    });
  }
  return bills.sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.key.localeCompare(b.key));
}

/**
 * Posts any due occurrence the daily cron has not posted yet (ADR-045), so a
 * missed or late cron run never leaves balances behind when someone opens the
 * app. Idempotent and cheap when nothing is due; failures are ignored here
 * because the cron still covers them.
 */
export async function postDueRecurring(claims: JwtClaims, householdId: string): Promise<number> {
  try {
    const [row] = await withRls(claims, (tx) =>
      tx.execute<{ posted: number }>(sql`select public.run_due_recurring(${householdId}) as posted`),
    );
    return Number(row?.posted ?? 0);
  } catch (error) {
    console.error("[recurring] catch-up failed", error);
    return 0;
  }
}
