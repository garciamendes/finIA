import { addDays, daysBetween, monthStart } from "@/lib/dates";

/** One day of income and expense; "scheduled" = from recurring rules or installments. */
export type DailyFlow = {
  day: string;
  incomeMinor: number;
  expenseMinor: number;
  scheduledIncomeMinor: number;
  scheduledExpenseMinor: number;
};

export type WindowSummary = {
  from: string;
  to: string;
  days: number;
  incomeMinor: number;
  expenseMinor: number;
  variableIncomeMinor: number;
  variableExpenseMinor: number;
  /** Variable income minus variable expense for every day of the window (missing days are 0). */
  dailyVariableNet: number[];
};

/** Average days per month, used to turn a window into monthly figures. */
export const DAYS_PER_MONTH = 30.44;

/** Totals over [from, to] (inclusive). */
export function summarizeWindow(flows: DailyFlow[], from: string, to: string): WindowSummary {
  const days = Math.max(1, daysBetween(from, to) + 1);
  const byDay = new Map(flows.map((f) => [f.day, f]));
  const summary: WindowSummary = {
    from,
    to,
    days,
    incomeMinor: 0,
    expenseMinor: 0,
    variableIncomeMinor: 0,
    variableExpenseMinor: 0,
    dailyVariableNet: [],
  };
  for (let i = 0; i < days; i++) {
    const f = byDay.get(addDays(from, i));
    const variableIncome = f ? f.incomeMinor - f.scheduledIncomeMinor : 0;
    const variableExpense = f ? f.expenseMinor - f.scheduledExpenseMinor : 0;
    summary.incomeMinor += f?.incomeMinor ?? 0;
    summary.expenseMinor += f?.expenseMinor ?? 0;
    summary.variableIncomeMinor += variableIncome;
    summary.variableExpenseMinor += variableExpense;
    summary.dailyVariableNet.push(variableIncome - variableExpense);
  }
  return summary;
}

/** Scales a window total to a monthly figure. */
export function perMonth(totalMinor: number, days: number): number {
  return Math.round((totalMinor * DAYS_PER_MONTH) / Math.max(1, days));
}

/** Income and expense per calendar month (YYYY-MM-01), oldest first, months without entries included. */
export function monthlyTotals(
  flows: DailyFlow[],
  fromMonth: string,
  toMonth: string,
): Array<{ month: string; incomeMinor: number; expenseMinor: number }> {
  const out = new Map<string, { month: string; incomeMinor: number; expenseMinor: number }>();
  for (let m = monthStart(fromMonth); m <= toMonth; m = monthStart(addDays(m, 32))) {
    out.set(m, { month: m, incomeMinor: 0, expenseMinor: 0 });
  }
  for (const f of flows) {
    const row = out.get(monthStart(f.day));
    if (!row) continue;
    row.incomeMinor += f.incomeMinor;
    row.expenseMinor += f.expenseMinor;
  }
  return [...out.values()];
}
