import { monthsUntil } from "@/features/goals/plan";

/**
 * Rule-based action plan: up to 5 prioritized, measurable suggestions. The
 * engine only computes numbers; wording lives in the message files
 * (`insights.actions.<kind>`). Amounts are rounded up to `stepMinor`
 * (10 units of the household currency) so they read as round targets.
 */
export const MAX_ACTIONS = 5;

export type ActionKind =
  "forecastNegative" | "overBudget" | "emergencyFund" | "goalFaster" | "goalPace" | "lowSavings" | "cardUsage";

export type Action = {
  kind: ActionKind;
  priority: number;
  /** Amounts in minor units; names as given. */
  params: Record<string, string | number>;
};

export type ActionPlanInput = {
  today: string;
  stepMinor: number;
  endOfMonthMinor: number;
  monthlyIncomeMinor: number;
  monthlyExpenseMinor: number;
  liquidMinor: number;
  overBudget: Array<{ category: string; overMinor: number }>;
  /** Largest variable expense category, monthly average. */
  topVariableCategory: { name: string; monthlyMinor: number } | null;
  goals: Array<{
    name: string;
    remainingMinor: number;
    targetDate: string | null;
    suggestedMonthlyMinor: number | null;
  }>;
  cards: { usedMinor: number; limitMinor: number } | null;
};

export const EMERGENCY_MONTHS = 3;
export const TARGET_SAVINGS_RATE = 0.1;
export const TARGET_CARD_USAGE = 0.3;

export function roundUp(minor: number, step: number): number {
  return Math.max(step, Math.ceil(minor / step) * step);
}

export function actionPlan(input: ActionPlanInput): Action[] {
  const step = input.stepMinor;
  const out: Action[] = [];

  if (input.endOfMonthMinor < 0) {
    out.push({ kind: "forecastNegative", priority: 100, params: { amount: roundUp(-input.endOfMonthMinor, step) } });
  }

  [...input.overBudget]
    .sort((a, b) => b.overMinor - a.overMinor)
    .slice(0, 2)
    .forEach((b, i) =>
      out.push({
        kind: "overBudget",
        priority: 90 - i,
        params: { category: b.category, amount: roundUp(b.overMinor, step) },
      }),
    );

  const monthlyExpense = input.monthlyExpenseMinor;
  if (monthlyExpense > 0) {
    const target = EMERGENCY_MONTHS * monthlyExpense;
    const gap = target - Math.max(0, input.liquidMinor);
    if (gap > 0) {
      out.push({
        kind: "emergencyFund",
        priority: 70,
        params: { amount: roundUp(gap / 12, step), months: EMERGENCY_MONTHS, target: roundUp(target, step) },
      });
    }
  }

  // Nearest-deadline goal that still needs money.
  const goal = input.goals
    .filter((g) => g.targetDate && g.remainingMinor > 0 && g.suggestedMonthlyMinor)
    .sort((a, b) => (a.targetDate ?? "").localeCompare(b.targetDate ?? ""))[0];
  if (goal?.suggestedMonthlyMinor) {
    const top = input.topVariableCategory;
    const cut = top ? roundUp(top.monthlyMinor * 0.15, step) : 0;
    const monthsNow = monthsUntil(input.today, goal.targetDate!);
    const monthsWithCut = Math.ceil(goal.remainingMinor / (goal.suggestedMonthlyMinor + cut));
    const saved = monthsNow - monthsWithCut;
    if (top && top.monthlyMinor >= step * 5 && saved >= 1) {
      out.push({
        kind: "goalFaster",
        priority: 60,
        params: { category: top.name, amount: cut, goal: goal.name, months: saved },
      });
    } else {
      out.push({
        kind: "goalPace",
        priority: 55,
        params: { goal: goal.name, amount: roundUp(goal.suggestedMonthlyMinor, step), date: goal.targetDate! },
      });
    }
  }

  const income = input.monthlyIncomeMinor;
  if (income > 0 && (income - monthlyExpense) / income < TARGET_SAVINGS_RATE) {
    const needed = TARGET_SAVINGS_RATE * income - (income - monthlyExpense);
    out.push({
      kind: "lowSavings",
      priority: 50,
      params: { amount: roundUp(needed, step), rate: TARGET_SAVINGS_RATE * 100 },
    });
  }

  if (input.cards && input.cards.limitMinor > 0) {
    const usage = input.cards.usedMinor / input.cards.limitMinor;
    if (usage > 0.5) {
      out.push({
        kind: "cardUsage",
        priority: 40,
        params: {
          amount: roundUp(input.cards.usedMinor - TARGET_CARD_USAGE * input.cards.limitMinor, step),
          percent: Math.round(usage * 100),
          targetPercent: TARGET_CARD_USAGE * 100,
        },
      });
    }
  }

  return out.sort((a, b) => b.priority - a.priority).slice(0, MAX_ACTIONS);
}
