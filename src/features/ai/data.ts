import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import { monthBudgets } from "@/features/budgets/queries";
import { monthlyTotals, type DailyFlow } from "@/features/insights/flows";
import { addMonths, monthEnd, monthStart } from "@/lib/dates";
import { currencyDigits } from "@/lib/money";
import { findAnomalies, type Anomaly, type AnomalyTransaction, type CategoryMonths } from "./anomalies";
import { monthFacts, type MonthFacts } from "./summary";

/** Read-only queries shared by the assistant page, the summary and the chat tools. All run under RLS. */

export async function monthTotals(claims: JwtClaims, householdId: string, fromMonth: string, toMonth: string) {
  const rows = await withRls(claims, (tx) =>
    tx.execute<{ day: string; income_minor: string; expense_minor: string }>(sql`
      select day::text as day, income_minor, expense_minor
      from public.daily_flows(${householdId}, ${fromMonth}::date, ${monthEnd(toMonth)}::date)`),
  );
  const flows: DailyFlow[] = rows.map((r) => ({
    day: r.day,
    incomeMinor: Number(r.income_minor),
    expenseMinor: Number(r.expense_minor),
    scheduledIncomeMinor: 0,
    scheduledExpenseMinor: 0,
  }));
  return monthlyTotals(flows, fromMonth, toMonth);
}

/** Facts for the monthly summary of `month` (YYYY-MM-01). */
export async function loadMonthFacts(
  claims: JwtClaims,
  householdId: string,
  month: string,
  today: string,
): Promise<MonthFacts> {
  const prev = addMonths(month, -1);
  const [totals, now, before] = await Promise.all([
    monthTotals(claims, householdId, prev, month),
    monthBudgets(claims, householdId, month),
    monthBudgets(claims, householdId, prev),
  ]);
  const prevByCategory = new Map(before.map((b) => [b.categoryId, b.spentMinor]));
  return monthFacts({
    month,
    partial: month === monthStart(today),
    incomeMinor: totals[1]?.incomeMinor ?? 0,
    expenseMinor: totals[1]?.expenseMinor ?? 0,
    prevIncomeMinor: totals[0]?.incomeMinor ?? 0,
    prevExpenseMinor: totals[0]?.expenseMinor ?? 0,
    categories: now.map((c) => ({
      name: c.name,
      thisMinor: c.spentMinor,
      prevMinor: prevByCategory.get(c.categoryId) ?? 0,
    })),
    overBudget: now
      .filter((b) => b.budgetMinor !== null && b.spentMinor > b.budgetMinor)
      .map((b) => ({ name: b.name, overMinor: b.spentMinor - (b.budgetMinor ?? 0) })),
  });
}

export const ANOMALY_HISTORY_MONTHS = 4;

/** Duplicates, possible forgotten subscriptions and category spikes (entries the user can see). */
export async function loadAnomalies(
  claims: JwtClaims,
  household: { id: string; currency: string },
  today: string,
): Promise<Anomaly[]> {
  const thisMonth = monthStart(today);
  const months = Array.from({ length: ANOMALY_HISTORY_MONTHS }, (_, i) =>
    addMonths(thisMonth, i - (ANOMALY_HISTORY_MONTHS - 1)),
  );
  const [rows, ...budgetMonths] = await Promise.all([
    withRls(claims, (tx) =>
      tx.execute<{
        id: string;
        occurred_on: string;
        type: "expense" | "income";
        amount_minor: string;
        account_id: string;
        account_name: string;
        description: string | null;
        category_name: string | null;
        scheduled: boolean;
      }>(sql`
        select t.id, t.occurred_on::text as occurred_on, t.type, t.amount_minor, t.account_id, a.name as account_name,
               t.description, c.name as category_name,
               (t.recurring_rule_id is not null or t.installment_plan_id is not null) as scheduled
        from public.transactions t
        join public.accounts a on a.id = t.account_id
        left join public.categories c on c.id = t.category_id
        where t.household_id = ${household.id} and t.deleted_at is null and t.type <> 'transfer'
          and t.occurred_on between ${months[0]!}::date and ${today}::date
        order by t.occurred_on
        limit 5000`),
    ),
    ...months.map((m) => monthBudgets(claims, household.id, m)),
  ]);
  const transactions: AnomalyTransaction[] = rows.map((r) => ({
    id: r.id,
    date: r.occurred_on,
    type: r.type,
    amountMinor: Number(r.amount_minor),
    accountId: r.account_id,
    accountName: r.account_name,
    description: r.description,
    categoryName: r.category_name,
    scheduled: r.scheduled,
  }));
  const categories = new Map<string, CategoryMonths>();
  budgetMonths.forEach((lines, i) => {
    for (const line of lines) {
      const entry = categories.get(line.categoryId) ?? { name: line.name, months: [] };
      entry.months.push({ month: months[i]!, totalMinor: line.spentMinor });
      categories.set(line.categoryId, entry);
    }
  });
  return findAnomalies({
    today,
    transactions,
    categories: [...categories.values()],
    // Ignore spikes smaller than 50 units of the currency (R$ 50, $50).
    minDeltaMinor: 50 * 10 ** currencyDigits(household.currency),
  });
}

/** Months the summary can describe: this month and the previous eleven. */
export function summaryMonths(today: string): string[] {
  const thisMonth = monthStart(today);
  return Array.from({ length: 12 }, (_, i) => addMonths(thisMonth, -i));
}
