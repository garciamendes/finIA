/**
 * Monthly summary. The facts (totals, changes, budget overruns) are computed
 * here and always shown; the model only writes a short narrative from them,
 * and the narrative is rejected if it contains a number not in the facts.
 */

export type CategoryChange = { name: string; thisMinor: number; prevMinor: number; deltaMinor: number };

export type MonthFacts = {
  month: string;
  /** The month is still in progress (compared with the whole previous month). */
  partial: boolean;
  incomeMinor: number;
  expenseMinor: number;
  netMinor: number;
  savingsRate: number | null;
  prevIncomeMinor: number;
  prevExpenseMinor: number;
  /** Change in spending vs the previous month, whole percent; null when the previous month had none. */
  expenseChangePercent: number | null;
  increases: CategoryChange[];
  decreases: CategoryChange[];
  overBudget: Array<{ name: string; overMinor: number }>;
};

export const MAX_CHANGES = 3;

export function monthFacts(input: {
  month: string;
  partial: boolean;
  incomeMinor: number;
  expenseMinor: number;
  prevIncomeMinor: number;
  prevExpenseMinor: number;
  categories: Array<{ name: string; thisMinor: number; prevMinor: number }>;
  overBudget: Array<{ name: string; overMinor: number }>;
}): MonthFacts {
  const changes = input.categories
    .map((c) => ({ ...c, deltaMinor: c.thisMinor - c.prevMinor }))
    .filter((c) => c.deltaMinor !== 0);
  return {
    month: input.month,
    partial: input.partial,
    incomeMinor: input.incomeMinor,
    expenseMinor: input.expenseMinor,
    netMinor: input.incomeMinor - input.expenseMinor,
    savingsRate:
      input.incomeMinor > 0 ? Math.floor(((input.incomeMinor - input.expenseMinor) * 100) / input.incomeMinor) : null,
    prevIncomeMinor: input.prevIncomeMinor,
    prevExpenseMinor: input.prevExpenseMinor,
    expenseChangePercent:
      input.prevExpenseMinor > 0
        ? Math.trunc(((input.expenseMinor - input.prevExpenseMinor) * 100) / input.prevExpenseMinor)
        : null,
    increases: changes
      .filter((c) => c.deltaMinor > 0)
      .sort((a, b) => b.deltaMinor - a.deltaMinor)
      .slice(0, MAX_CHANGES),
    decreases: changes
      .filter((c) => c.deltaMinor < 0)
      .sort((a, b) => a.deltaMinor - b.deltaMinor)
      .slice(0, MAX_CHANGES),
    overBudget: [...input.overBudget].sort((a, b) => b.overMinor - a.overMinor),
  };
}

/** The facts as the model sees them: every amount already formatted, nothing to compute. */
export function factsForModel(facts: MonthFacts, money: (minor: number) => string, monthLabel: string) {
  const change = (c: CategoryChange) => ({
    category: c.name,
    thisMonth: money(c.thisMinor),
    previousMonth: money(c.prevMinor),
    difference: money(Math.abs(c.deltaMinor)),
  });
  return {
    month: monthLabel,
    monthInProgress: facts.partial,
    income: money(facts.incomeMinor),
    spending: money(facts.expenseMinor),
    balance: money(facts.netMinor),
    savingsRatePercent: facts.savingsRate === null ? null : `${facts.savingsRate}%`,
    previousMonthIncome: money(facts.prevIncomeMinor),
    previousMonthSpending: money(facts.prevExpenseMinor),
    spendingChangePercent: facts.expenseChangePercent === null ? null : `${Math.abs(facts.expenseChangePercent)}%`,
    spendingWent: facts.expenseChangePercent === null ? null : facts.expenseChangePercent >= 0 ? "up" : "down",
    categoriesUp: facts.increases.map(change),
    categoriesDown: facts.decreases.map(change),
    overBudget: facts.overBudget.map((b) => ({ category: b.name, over: money(b.overMinor) })),
  };
}
