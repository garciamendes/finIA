export type BudgetLevel = "ok" | "warning" | "over";

/** Alert thresholds, in percent of the budget. */
export const BUDGET_THRESHOLDS = [80, 100] as const;
export type BudgetThreshold = (typeof BUDGET_THRESHOLDS)[number];

export function budgetLevel(spentMinor: number, budgetMinor: number): BudgetLevel {
  if (budgetMinor <= 0) return spentMinor > 0 ? "over" : "ok";
  if (spentMinor * 100 >= budgetMinor * 100) return "over";
  if (spentMinor * 100 >= budgetMinor * 80) return "warning";
  return "ok";
}

/** Percent used, rounded down, capped for display at 999. */
export function budgetPercent(spentMinor: number, budgetMinor: number): number {
  if (budgetMinor <= 0) return spentMinor > 0 ? 999 : 0;
  return Math.min(999, Math.floor((spentMinor * 100) / budgetMinor));
}

/** The highest threshold crossed by going from `before` to `after` spent, if any. */
export function crossedThreshold(beforeMinor: number, afterMinor: number, budgetMinor: number): BudgetThreshold | null {
  if (budgetMinor <= 0) return null;
  let crossed: BudgetThreshold | null = null;
  for (const t of BUDGET_THRESHOLDS) {
    const limit = budgetMinor * t;
    if (beforeMinor * 100 < limit && afterMinor * 100 >= limit) crossed = t;
  }
  return crossed;
}
