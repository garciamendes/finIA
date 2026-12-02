import { addMonths } from "@/lib/dates";

/**
 * What-if simulator: "what if I save X more per month?". All figures are
 * computed here from the same monthly averages the insights page uses; the
 * model may only put them into words.
 */

export type SimulationInput = {
  today: string;
  extraMonthlyMinor: number;
  monthlyIncomeMinor: number;
  monthlyExpenseMinor: number;
  liquidMinor: number;
  goals: Array<{ id: string; name: string; remainingMinor: number; suggestedMonthlyMinor: number | null }>;
};

export type GoalSimulation = {
  id: string;
  name: string;
  remainingMinor: number;
  /** Months to reach the goal at the suggested pace, when it has a target date. */
  monthsAtPace: number | null;
  /** Months with the suggested pace plus the extra (or the extra alone without a pace). */
  monthsWithExtra: number;
  reachedOn: string;
  monthsSaved: number | null;
};

export type Simulation = {
  extraMonthlyMinor: number;
  surplusNowMinor: number;
  surplusNewMinor: number;
  /** Whole percent of income saved; null without income. */
  savingsRateNow: number | null;
  savingsRateNew: number | null;
  extra6Minor: number;
  extra12Minor: number;
  /** Months of expenses covered by liquid money, now and after 12 months of the extra. Tenths of a month. */
  emergencyMonthsNow: number | null;
  emergencyMonthsIn12: number | null;
  goals: GoalSimulation[];
};

const rate = (surplus: number, income: number) => (income > 0 ? Math.floor((surplus * 100) / income) : null);
const months = (remaining: number, perMonth: number) => Math.max(1, Math.ceil(remaining / perMonth));
const tenths = (value: number) => Math.floor(value * 10) / 10;

export function simulate(input: SimulationInput): Simulation {
  const extra = Math.max(0, input.extraMonthlyMinor);
  const surplusNow = input.monthlyIncomeMinor - input.monthlyExpenseMinor;
  const surplusNew = surplusNow + extra;
  const expense = input.monthlyExpenseMinor;
  return {
    extraMonthlyMinor: extra,
    surplusNowMinor: surplusNow,
    surplusNewMinor: surplusNew,
    savingsRateNow: rate(surplusNow, input.monthlyIncomeMinor),
    savingsRateNew: rate(surplusNew, input.monthlyIncomeMinor),
    extra6Minor: extra * 6,
    extra12Minor: extra * 12,
    emergencyMonthsNow: expense > 0 ? tenths(Math.max(0, input.liquidMinor) / expense) : null,
    emergencyMonthsIn12: expense > 0 ? tenths(Math.max(0, input.liquidMinor + extra * 12) / expense) : null,
    goals:
      extra > 0
        ? input.goals
            .filter((g) => g.remainingMinor > 0)
            .map((g) => {
              const pace = g.suggestedMonthlyMinor && g.suggestedMonthlyMinor > 0 ? g.suggestedMonthlyMinor : null;
              const atPace = pace ? months(g.remainingMinor, pace) : null;
              const withExtra = months(g.remainingMinor, (pace ?? 0) + extra);
              return {
                id: g.id,
                name: g.name,
                remainingMinor: g.remainingMinor,
                monthsAtPace: atPace,
                monthsWithExtra: withExtra,
                reachedOn: addMonths(input.today, withExtra),
                monthsSaved: atPace === null ? null : atPace - withExtra,
              };
            })
        : [],
  };
}
