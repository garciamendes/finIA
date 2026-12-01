import "server-only";
import { sql } from "drizzle-orm";
import { cache } from "react";
import { withRls, type JwtClaims } from "@/db/client";
import { listAccounts } from "@/features/accounts/queries";
import { monthBudgets, type BudgetLine } from "@/features/budgets/queries";
import { listGoals, type GoalSummary } from "@/features/goals/queries";
import { listRules, type RuleSummary } from "@/features/recurring/queries";
import { occurrencesUntil } from "@/features/recurring/schedule";
import { addDays, addMonths, monthEnd, monthStart } from "@/lib/dates";
import { currencyDigits } from "@/lib/money";
import { actionPlan, type Action } from "./action-plan";
import { monthlyTotals, perMonth, summarizeWindow, type DailyFlow } from "./flows";
import { forecast, FORECAST_MONTHS, type Forecast, type ScheduledFlow } from "./forecast";
import { healthScore, type HealthScore } from "./score";

/** History used for averages: the last 90 days (or since the first entry). */
export const WINDOW_DAYS = 90;
const BAR_MONTHS = 6;

export type Insights = {
  today: string;
  balanceMinor: number;
  liquidMinor: number;
  window: { from: string; to: string; days: number };
  score: HealthScore;
  forecast: Forecast;
  scheduledCount: number;
  actions: Action[];
  months: Array<{ month: string; incomeMinor: number; expenseMinor: number }>;
  /** This month's spending per top-level category, largest first. */
  categories: Array<{ id: string; name: string; color: BudgetLine["color"]; spentMinor: number }>;
  budgets: BudgetLine[];
  goals: GoalSummary[];
  fixedMonthlyMinor: number;
  variableMonthlyExpenseMinor: number;
  variableMonthlyIncomeMinor: number;
};

type Household = { id: string; currency: string; timezone: string };

function toFlows(
  rows: Array<{
    day: string;
    income_minor: string;
    expense_minor: string;
    scheduled_income_minor: string;
    scheduled_expense_minor: string;
  }>,
): DailyFlow[] {
  return rows.map((r) => ({
    day: r.day,
    incomeMinor: Number(r.income_minor),
    expenseMinor: Number(r.expense_minor),
    scheduledIncomeMinor: Number(r.scheduled_income_minor),
    scheduledExpenseMinor: Number(r.scheduled_expense_minor),
  }));
}

/** A rule's average monthly amount (weekly ×52/12, yearly /12). */
export function monthlyRuleAmount(rule: Pick<RuleSummary, "amountMinor" | "frequency" | "intervalCount">): number {
  const per = rule.amountMinor / rule.intervalCount;
  if (rule.frequency === "weekly") return Math.round((per * 52) / 12);
  if (rule.frequency === "yearly") return Math.round(per / 12);
  return Math.round(per);
}

/** Everything the dashboard and the insights page show. Cached per request. */
export const loadInsights = cache(async function loadInsights(
  claims: JwtClaims,
  household: Household,
  today: string,
): Promise<Insights> {
  const hh = household.id;
  const horizon = monthEnd(addMonths(today, FORECAST_MONTHS));
  const barsFrom = monthStart(addMonths(today, -(BAR_MONTHS - 1)));
  const thisMonth = monthStart(today);
  const lastMonth = addMonths(thisMonth, -1);

  const [accounts, rules, goals, budgetsNow, budgetsLast, db] = await Promise.all([
    listAccounts(claims, hh),
    listRules(claims, hh),
    listGoals(claims, hh, today),
    monthBudgets(claims, hh, thisMonth),
    monthBudgets(claims, hh, lastMonth),
    withRls(claims, async (tx) => {
      const [first] = await tx.execute<{ day: string | null }>(sql`select public.first_entry_day(${hh})::text as day`);
      const past = await tx.execute<{
        day: string;
        income_minor: string;
        expense_minor: string;
        scheduled_income_minor: string;
        scheduled_expense_minor: string;
      }>(sql`select day::text as day, income_minor, expense_minor, scheduled_income_minor, scheduled_expense_minor
             from public.daily_flows(${hh}, ${barsFrom}::date, ${today}::date)`);
      const future = await tx.execute<{ day: string; net_minor: string }>(sql`
        select day::text as day, (income_minor - expense_minor) as net_minor
        from public.daily_flows(${hh}, ${addDays(today, 1)}::date, ${horizon}::date)`);
      const [installments] = await tx.execute<{ total: string | null }>(sql`
        select sum(t.amount_minor) as total from public.transactions t
        where t.household_id = ${hh} and t.deleted_at is null and t.type = 'expense'
          and t.installment_plan_id is not null and t.occurred_on between ${thisMonth}::date and ${monthEnd(today)}::date`);
      const from = addDays(today, -(WINDOW_DAYS - 1));
      const top = await tx.execute<{ name: string; total: string }>(sql`
        select coalesce(p.name, c.name) as name, sum(t.amount_minor) as total
        from public.transactions t
        join public.categories c on c.id = t.category_id
        left join public.categories p on p.id = c.parent_id
        where t.household_id = ${hh} and t.deleted_at is null and t.type = 'expense'
          and t.recurring_rule_id is null and t.installment_plan_id is null
          and t.occurred_on between ${from}::date and ${today}::date
        group by 1 order by 2 desc limit 1`);
      return {
        firstDay: first?.day ?? null,
        past: toFlows(past),
        future: future.map((r) => ({ day: r.day, amountMinor: Number(r.net_minor) })),
        installmentsThisMonth: Number(installments?.total ?? 0),
        top: top[0] ? { name: top[0].name, total: Number(top[0].total) } : null,
      };
    }),
  ]);

  // History window.
  let windowFrom = addDays(today, -(WINDOW_DAYS - 1));
  if (db.firstDay && db.firstDay > windowFrom) windowFrom = db.firstDay;
  if (windowFrom > today) windowFrom = today;
  const windowSummary = summarizeWindow(db.past, windowFrom, today);

  const active = accounts.filter((a) => !a.archived);
  const balanceMinor = active.reduce((s, a) => s + a.balanceMinor, 0);
  const liquidMinor = active.filter((a) => a.type !== "credit_card").reduce((s, a) => s + a.balanceMinor, 0);
  const cards = active.filter((a) => a.creditCard?.limitMinor);
  const cardTotals = cards.length
    ? {
        usedMinor: cards.reduce((s, a) => s + Math.max(0, -a.committedMinor), 0),
        limitMinor: cards.reduce((s, a) => s + (a.creditCard?.limitMinor ?? 0), 0),
      }
    : null;

  const activeRules = rules.filter((r) => !r.paused && r.nextOn);
  const fixedMonthlyMinor =
    activeRules.filter((r) => r.type === "expense").reduce((s, r) => s + monthlyRuleAmount(r), 0) +
    db.installmentsThisMonth;

  // Budget adherence: last month when it had budgets (a full month), else this month so far.
  const budgetMonth = budgetsLast.some((b) => b.budgetMinor !== null) ? budgetsLast : budgetsNow;
  const budgeted = budgetMonth.filter((b) => b.budgetMinor !== null);

  const score = healthScore({
    windowDays: windowSummary.days,
    incomeMinor: windowSummary.incomeMinor,
    expenseMinor: windowSummary.expenseMinor,
    fixedMonthlyMinor,
    liquidMinor,
    budgets: budgeted.length
      ? { count: budgeted.length, withinCount: budgeted.filter((b) => b.spentMinor <= (b.budgetMinor ?? 0)).length }
      : null,
    cards: cardTotals,
  });

  const scheduled: ScheduledFlow[] = [...db.future];
  for (const rule of activeRules) {
    if (rule.type === "transfer") continue;
    const sign = rule.type === "income" ? 1 : -1;
    for (const day of occurrencesUntil(rule, rule.generatedCount, horizon, 400)) {
      if (day > today) scheduled.push({ day, amountMinor: sign * rule.amountMinor });
    }
  }
  const fc = forecast({ today, balanceMinor, scheduled, dailyVariableNet: windowSummary.dailyVariableNet });

  const step = 10 * 10 ** currencyDigits(household.currency);
  const actions = actionPlan({
    today,
    stepMinor: step,
    endOfMonthMinor: fc.endOfMonth.expectedMinor,
    monthlyIncomeMinor: score.monthlyIncomeMinor,
    monthlyExpenseMinor: score.monthlyExpenseMinor,
    liquidMinor,
    overBudget: budgetsNow
      .filter((b) => b.budgetMinor !== null && b.spentMinor > b.budgetMinor)
      .map((b) => ({ category: b.name, overMinor: b.spentMinor - (b.budgetMinor ?? 0) })),
    topVariableCategory: db.top
      ? { name: db.top.name, monthlyMinor: perMonth(db.top.total, windowSummary.days) }
      : null,
    goals: goals
      .filter((g) => g.status === "active")
      .map((g) => ({
        name: g.name,
        remainingMinor: g.targetMinor - g.savedMinor,
        targetDate: g.targetDate,
        suggestedMonthlyMinor: g.suggestedMonthlyMinor,
      })),
    cards: cardTotals,
  });

  return {
    today,
    balanceMinor,
    liquidMinor,
    window: { from: windowFrom, to: today, days: windowSummary.days },
    score,
    forecast: fc,
    scheduledCount: scheduled.filter((s) => s.day > today).length,
    actions,
    months: monthlyTotals(db.past, barsFrom, thisMonth),
    categories: budgetsNow
      .filter((b) => b.spentMinor > 0)
      .sort((a, b) => b.spentMinor - a.spentMinor)
      .map((b) => ({ id: b.categoryId, name: b.name, color: b.color, spentMinor: b.spentMinor })),
    budgets: budgetsNow,
    goals,
    fixedMonthlyMinor,
    variableMonthlyExpenseMinor: perMonth(windowSummary.variableExpenseMinor, windowSummary.days),
    variableMonthlyIncomeMinor: perMonth(windowSummary.variableIncomeMinor, windowSummary.days),
  };
});
