import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import type { InstallmentRow } from "./progress";

/**
 * Every installment the caller can see, with its plan, account and category.
 * RLS hides other members' private purchases, so they never show up here.
 */
export async function listInstallments(claims: JwtClaims, householdId: string): Promise<InstallmentRow[]> {
  const rows = await withRls(claims, (tx) =>
    tx.execute<{
      plan_id: string;
      id: string;
      installment_number: number;
      installments: number;
      amount_minor: string;
      occurred_on: string;
      invoice_month: string | null;
      paid_on: string | null;
      awaiting_receipt: boolean;
      description: string | null;
      account_id: string;
      account_name: string;
      closing_day: number | null;
      due_day: number | null;
      category_name: string | null;
      category_icon: string | null;
      category_color: string | null;
    }>(sql`
      select ip.id as plan_id, t.id, t.installment_number, ip.installments, t.amount_minor,
             t.occurred_on::text as occurred_on, t.invoice_month::text as invoice_month, t.paid_on::text as paid_on,
             t.awaiting_receipt,
             coalesce(ip.description, t.description) as description,
             a.id as account_id, a.name as account_name, cc.closing_day, cc.due_day,
             c.name as category_name, c.icon as category_icon, c.color as category_color
      from public.transactions t
      join public.installment_plans ip on ip.id = t.installment_plan_id
      join public.accounts a on a.id = t.account_id
      left join public.credit_card_details cc on cc.account_id = a.id and a.type = 'credit_card'
      left join public.categories c on c.id = t.category_id
      where t.household_id = ${householdId} and t.deleted_at is null
      order by ip.id, t.installment_number`),
  );
  return rows.map((r) => ({
    planId: r.plan_id,
    transactionId: r.id,
    number: r.installment_number,
    count: r.installments,
    amountMinor: Number(r.amount_minor),
    occurredOn: r.occurred_on,
    invoiceMonth: r.invoice_month,
    paidOn: r.paid_on,
    awaiting: r.awaiting_receipt,
    description: r.description,
    account: { id: r.account_id, name: r.account_name },
    card: r.closing_day !== null && r.due_day !== null ? { closingDay: r.closing_day, dueDay: r.due_day } : null,
    category:
      r.category_name !== null
        ? { name: r.category_name, icon: r.category_icon ?? "tag", color: r.category_color ?? "slate" }
        : null,
  }));
}
