import type { Anomaly } from "./anomalies";
import type { Simulation } from "./simulate";

/** What the model sees when asked to explain a finding: preformatted, nothing left to compute. */

export function explainAnomalyFacts(a: Anomaly, money: (minor: number) => string) {
  switch (a.kind) {
    case "duplicate":
      return {
        finding: "possible duplicate charge",
        description: a.description,
        account: a.accountName,
        amount: money(a.amountMinor),
        firstDate: a.otherDate,
        secondDate: a.date,
      };
    case "subscription":
      return {
        finding: "repeating charge not set up as a recurring bill (possible forgotten subscription)",
        description: a.description,
        typicalMonthlyAmount: money(a.monthlyMinor),
        costPerYear: money(a.yearlyMinor),
        monthsSeen: a.months,
        lastCharge: a.lastDate,
      };
    case "spike":
      return {
        finding: "category spending well above its usual level",
        category: a.category,
        month: a.month.slice(0, 7),
        spentThisMonth: money(a.amountMinor),
        usualMonthlyAverage: money(a.averageMinor),
        percentAboveAverage: `${a.increasePercent}%`,
      };
  }
}

export function explainSimulationFacts(s: Simulation, money: (minor: number) => string) {
  return {
    question: `What if the household saves ${money(s.extraMonthlyMinor)} more per month?`,
    monthlySurplusNow: money(s.surplusNowMinor),
    monthlySurplusWithExtra: money(s.surplusNewMinor),
    savingsRateNow: s.savingsRateNow === null ? null : `${s.savingsRateNow}%`,
    savingsRateWithExtra: s.savingsRateNew === null ? null : `${s.savingsRateNew}%`,
    extraSavedIn6Months: money(s.extra6Minor),
    extraSavedIn12Months: money(s.extra12Minor),
    emergencyFundMonthsNow: s.emergencyMonthsNow,
    emergencyFundMonthsAfter12Months: s.emergencyMonthsIn12,
    goals: s.goals.map((g) => ({
      goal: g.name,
      remaining: money(g.remainingMinor),
      monthsAtCurrentPlan: g.monthsAtPace,
      monthsWithExtra: g.monthsWithExtra,
      reachedBy: g.reachedOn.slice(0, 7),
      monthsSooner: g.monthsSaved,
    })),
  };
}
