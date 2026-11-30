import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import { listTransactions, type TransactionListItem } from "@/features/transactions/queries";
import { addMonths } from "@/lib/dates";
import { currentInvoiceMonth, invoicePeriod, invoiceStatus, type InvoicePeriod, type InvoiceStatus } from "./invoice";

export type InvoiceSummary = InvoicePeriod & {
  chargesMinor: number;
  refundsMinor: number;
  paymentsMinor: number;
  /** Charges minus refunds. */
  totalMinor: number;
  remainingMinor: number;
  status: InvoiceStatus;
  /** Other members' private purchases: counted in the total, not listed. */
  hiddenMinor: number;
  hiddenCount: number;
};

export type CardInvoices = {
  closingDay: number;
  dueDay: number;
  limitMinor: number | null;
  invoices: InvoiceSummary[];
  current: string;
};

/** Invoices of a card from `monthsBack` months ago to `monthsAhead` (future installments). */
export async function cardInvoices(
  claims: JwtClaims,
  householdId: string,
  accountId: string,
  today: string,
  monthsBack = 6,
  monthsAhead = 12,
): Promise<CardInvoices | null> {
  return withRls(claims, async (tx) => {
    const [card] = await tx.execute<{ closing_day: number; due_day: number; limit_minor: string | null }>(sql`
      select closing_day, due_day, limit_minor from public.credit_card_details where account_id = ${accountId}`);
    if (!card) return null;
    const current = currentInvoiceMonth(today, card.closing_day);
    const from = addMonths(current, -monthsBack);
    const to = addMonths(current, monthsAhead);
    const rows = await tx.execute<{
      invoice_month: string;
      charges_minor: string;
      refunds_minor: string;
      payments_minor: string;
      hidden_minor: string;
      hidden_count: number;
    }>(sql`select invoice_month::text as invoice_month, charges_minor, refunds_minor, payments_minor, hidden_minor, hidden_count
           from public.invoice_totals(${householdId}, ${accountId}, ${from}::date, ${to}::date)`);
    const byMonth = new Map(rows.map((r) => [r.invoice_month, r]));
    const invoices: InvoiceSummary[] = [];
    for (let month = from; month <= to; month = addMonths(month, 1)) {
      const r = byMonth.get(month);
      if (!r && month !== current) continue;
      const period = invoicePeriod(month, card.closing_day, card.due_day);
      const charges = Number(r?.charges_minor ?? 0);
      const refunds = Number(r?.refunds_minor ?? 0);
      const payments = Number(r?.payments_minor ?? 0);
      const total = charges - refunds;
      invoices.push({
        ...period,
        chargesMinor: charges,
        refundsMinor: refunds,
        paymentsMinor: payments,
        totalMinor: total,
        remainingMinor: Math.max(0, total - payments),
        status: invoiceStatus({ today, period, total, paid: payments }),
        hiddenMinor: Number(r?.hidden_minor ?? 0),
        hiddenCount: Number(r?.hidden_count ?? 0),
      });
    }
    return {
      closingDay: card.closing_day,
      dueDay: card.due_day,
      limitMinor: card.limit_minor === null ? null : Number(card.limit_minor),
      invoices,
      current,
    };
  });
}

/** Entries of one invoice that the caller can see (purchases, refunds and payments). */
export async function invoiceEntries(
  claims: JwtClaims,
  householdId: string,
  accountId: string,
  month: string,
): Promise<TransactionListItem[]> {
  const ids = await withRls(claims, (tx) =>
    tx.execute<{ id: string }>(sql`
      select id from public.transactions
      where household_id = ${householdId} and deleted_at is null and invoice_month = ${month}::date
        and (account_id = ${accountId} or to_account_id = ${accountId})`),
  );
  if (ids.length === 0) return [];
  const wanted = new Set(ids.map((r) => r.id));
  // Reuse the list query (joins, tags) with a wide date range so future installments show.
  const page = await listTransactions(
    claims,
    householdId,
    { accountId, from: addMonths(month, -2), to: addMonths(month, 2) },
    null,
    500,
  );
  return page.items.filter((i) => wanted.has(i.id));
}
