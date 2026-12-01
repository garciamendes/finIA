import { perMonth } from "./flows";

/**
 * Financial health score, 0–100. Deterministic and explainable: every
 * component is scored on its own (linear between a "worst" and a "best"
 * value), then averaged with fixed weights. Components without data are left
 * out and the remaining weights are rescaled. See docs/SCORING.md.
 */
export const SCORE_COMPONENTS = [
  "savingsRate",
  "fixedCosts",
  "emergencyFund",
  "budgetAdherence",
  "creditUsage",
] as const;
export type ScoreComponentKey = (typeof SCORE_COMPONENTS)[number];

export const SCORE_WEIGHTS: Record<ScoreComponentKey, number> = {
  savingsRate: 25,
  fixedCosts: 20,
  emergencyFund: 25,
  budgetAdherence: 15,
  creditUsage: 15,
};

/** [worst, best] for each component's measured value. */
export const SCORE_RANGES: Record<ScoreComponentKey, [number, number]> = {
  savingsRate: [0, 0.2], // share of income kept
  fixedCosts: [0.8, 0.5], // fixed commitments / income
  emergencyFund: [0, 6], // months of expenses covered
  budgetAdherence: [0, 1], // share of budgeted categories within budget
  creditUsage: [0.9, 0.3], // card limit used
};

/** Below this much history the total is not shown (components still are). */
export const MIN_SCORE_DAYS = 14;
/** At least this share of the weights must have data for a total. */
export const MIN_SCORE_WEIGHT = 50;

export type ScoreInput = {
  /** Length of the history window, in days. */
  windowDays: number;
  incomeMinor: number;
  expenseMinor: number;
  /** Monthly fixed commitments: active recurring expenses + installments due this month. */
  fixedMonthlyMinor: number;
  /** Money available today in checking, savings, cash and investment accounts. */
  liquidMinor: number;
  budgets: { count: number; withinCount: number } | null;
  cards: { usedMinor: number; limitMinor: number } | null;
};

export type ScoreComponent = {
  key: ScoreComponentKey;
  weight: number;
  /** The measured value (rate, ratio or months), null when there is no data. */
  value: number | null;
  score: number | null;
};

export type ScoreBand = "great" | "good" | "fair" | "low";

export type HealthScore = {
  score: number | null;
  band: ScoreBand | null;
  components: ScoreComponent[];
  monthlyIncomeMinor: number;
  monthlyExpenseMinor: number;
};

/** Linear 0–100 between `worst` and `best` (either direction), clamped. */
export function linearScore(value: number, worst: number, best: number): number {
  const t = (value - worst) / (best - worst);
  return Math.round(Math.min(1, Math.max(0, t)) * 100);
}

export function scoreBand(score: number): ScoreBand {
  if (score >= 80) return "great";
  if (score >= 60) return "good";
  if (score >= 40) return "fair";
  return "low";
}

export function healthScore(input: ScoreInput): HealthScore {
  const monthlyIncome = perMonth(input.incomeMinor, input.windowDays);
  const monthlyExpense = perMonth(input.expenseMinor, input.windowDays);
  const values: Record<ScoreComponentKey, number | null> = {
    savingsRate: input.incomeMinor > 0 ? (input.incomeMinor - input.expenseMinor) / input.incomeMinor : null,
    fixedCosts: monthlyIncome > 0 ? input.fixedMonthlyMinor / monthlyIncome : null,
    emergencyFund: monthlyExpense > 0 ? Math.max(0, input.liquidMinor) / monthlyExpense : null,
    budgetAdherence: input.budgets && input.budgets.count > 0 ? input.budgets.withinCount / input.budgets.count : null,
    creditUsage:
      input.cards && input.cards.limitMinor > 0 ? Math.max(0, input.cards.usedMinor) / input.cards.limitMinor : null,
  };
  const components = SCORE_COMPONENTS.map((key) => {
    const value = values[key];
    const [worst, best] = SCORE_RANGES[key];
    return { key, weight: SCORE_WEIGHTS[key], value, score: value === null ? null : linearScore(value, worst, best) };
  });
  const available = components.filter((c) => c.score !== null);
  const weight = available.reduce((s, c) => s + c.weight, 0);
  const enough = input.windowDays >= MIN_SCORE_DAYS && weight >= MIN_SCORE_WEIGHT;
  const score = enough ? Math.round(available.reduce((s, c) => s + c.weight * (c.score ?? 0), 0) / weight) : null;
  return {
    score,
    band: score === null ? null : scoreBand(score),
    components,
    monthlyIncomeMinor: monthlyIncome,
    monthlyExpenseMinor: monthlyExpense,
  };
}
