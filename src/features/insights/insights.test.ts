import { describe, expect, it } from "vitest";
import { actionPlan, roundUp, type ActionPlanInput } from "./action-plan";
import { monthlyTotals, perMonth, summarizeWindow } from "./flows";
import { forecast, mean, stdDev } from "./forecast";
import { healthScore, linearScore, scoreBand, type ScoreInput } from "./score";

describe("flows", () => {
  const flows = [
    { day: "2026-03-01", incomeMinor: 500000, expenseMinor: 0, scheduledIncomeMinor: 500000, scheduledExpenseMinor: 0 },
    { day: "2026-03-02", incomeMinor: 0, expenseMinor: 12000, scheduledIncomeMinor: 0, scheduledExpenseMinor: 2000 },
    { day: "2026-04-05", incomeMinor: 1000, expenseMinor: 3000, scheduledIncomeMinor: 0, scheduledExpenseMinor: 0 },
  ];
  it("summarizes a window and fills missing days with zero", () => {
    const s = summarizeWindow(flows, "2026-03-01", "2026-03-04");
    expect(s.days).toBe(4);
    expect(s.incomeMinor).toBe(500000);
    expect(s.expenseMinor).toBe(12000);
    expect(s.variableIncomeMinor).toBe(0);
    expect(s.variableExpenseMinor).toBe(10000);
    expect(s.dailyVariableNet).toEqual([0, -10000, 0, 0]);
  });
  it("scales to a month", () => {
    expect(perMonth(9000, 90)).toBe(3044);
  });
  it("groups by month, keeping empty months", () => {
    expect(monthlyTotals(flows, "2026-02-01", "2026-04-01")).toEqual([
      { month: "2026-02-01", incomeMinor: 0, expenseMinor: 0 },
      { month: "2026-03-01", incomeMinor: 500000, expenseMinor: 12000 },
      { month: "2026-04-01", incomeMinor: 1000, expenseMinor: 3000 },
    ]);
  });
});

describe("health score", () => {
  const base: ScoreInput = {
    windowDays: 90,
    incomeMinor: 3_000_000, // 30k over 90 days ≈ 10,147/month
    expenseMinor: 2_400_000, // 20% saved
    fixedMonthlyMinor: 507_300, // ≈ 50% of monthly income
    liquidMinor: 4_870_000, // ≈ 6 months of expenses
    budgets: { count: 4, withinCount: 4 },
    cards: { usedMinor: 300, limitMinor: 1000 },
  };
  it("scores each component linearly between worst and best", () => {
    expect(linearScore(0.1, 0, 0.2)).toBe(50);
    expect(linearScore(0.65, 0.8, 0.5)).toBe(50);
    expect(linearScore(-1, 0, 0.2)).toBe(0);
    expect(linearScore(9, 0, 6)).toBe(100);
  });
  it("gives 100 when every component is at its best", () => {
    const s = healthScore(base);
    expect(s.components.map((c) => c.score)).toEqual([100, 100, 100, 100, 100]);
    expect(s.score).toBe(100);
    expect(s.band).toBe("great");
  });
  it("weights components and rescales when some have no data", () => {
    const s = healthScore({ ...base, expenseMinor: 3_000_000, budgets: null, cards: null });
    // savings 0 (w25), fixed 100 (w20), emergency ≈ 4.8 months → 80 (w25), out of 70
    const emergency = s.components.find((c) => c.key === "emergencyFund")!;
    expect(emergency.value).toBeCloseTo(4.8, 1);
    expect(s.score).toBe(Math.round((0 * 25 + 100 * 20 + emergency.score! * 25) / 70));
    expect(s.components.find((c) => c.key === "budgetAdherence")!.score).toBeNull();
  });
  it("needs enough history and data for a total", () => {
    expect(healthScore({ ...base, windowDays: 10 }).score).toBeNull();
    const empty = healthScore({ ...base, incomeMinor: 0, expenseMinor: 0, budgets: null });
    expect(empty.score).toBeNull();
    expect(empty.components.find((c) => c.key === "creditUsage")!.score).toBe(100);
  });
  it("bands", () => {
    expect([85, 60, 45, 10].map(scoreBand)).toEqual(["great", "good", "fair", "low"]);
  });
});

describe("forecast", () => {
  it("adds scheduled money on its date and the daily average over time", () => {
    const f = forecast({
      today: "2026-03-15",
      balanceMinor: 100000,
      scheduled: [
        { day: "2026-03-15", amountMinor: -99999 }, // today: already in the balance
        { day: "2026-03-20", amountMinor: -50000 },
        { day: "2026-04-05", amountMinor: 300000 },
      ],
      dailyVariableNet: [-1000, -1000, -1000, -1000],
      months: 2,
    });
    expect(f.points.map((p) => p.day)).toEqual(["2026-03-15", "2026-03-31", "2026-04-30", "2026-05-31"]);
    expect(f.endOfMonth.expectedMinor).toBe(100000 - 50000 - 16 * 1000);
    expect(f.points[2]!.expectedMinor).toBe(100000 - 50000 + 300000 - 46 * 1000);
    // No variation in history → no band.
    expect(f.points[2]!.lowMinor).toBe(f.points[2]!.expectedMinor);
  });
  it("widens the band with the square root of time", () => {
    const f = forecast({ today: "2026-03-01", balanceMinor: 0, scheduled: [], dailyVariableNet: [0, 2000], months: 1 });
    const sd = stdDev([0, 2000]);
    expect(mean([0, 2000])).toBe(1000);
    const eom = f.endOfMonth;
    expect(eom.highMinor - eom.expectedMinor).toBe(Math.round(1.28 * sd * Math.sqrt(30)));
    expect(f.points[0]!.highMinor).toBe(f.points[0]!.lowMinor);
  });
});

describe("action plan", () => {
  const base: ActionPlanInput = {
    today: "2026-03-01",
    stepMinor: 1000,
    endOfMonthMinor: 50000,
    monthlyIncomeMinor: 1_000_000,
    monthlyExpenseMinor: 700_000,
    liquidMinor: 5_000_000,
    overBudget: [],
    topVariableCategory: null,
    goals: [],
    cards: null,
  };
  it("rounds amounts up to the step", () => {
    expect(roundUp(1, 1000)).toBe(1000);
    expect(roundUp(15001, 1000)).toBe(16000);
  });
  it("suggests nothing when things look fine", () => {
    expect(actionPlan(base)).toEqual([]);
  });
  it("prioritizes a negative month end, then budgets", () => {
    const plan = actionPlan({
      ...base,
      endOfMonthMinor: -12345,
      overBudget: [
        { category: "Food", overMinor: 5000 },
        { category: "Fun", overMinor: 9000 },
        { category: "Misc", overMinor: 100 },
      ],
    });
    expect(plan.map((a) => a.kind)).toEqual(["forecastNegative", "overBudget", "overBudget"]);
    expect(plan[0]!.params.amount).toBe(13000);
    expect(plan[1]!.params).toEqual({ category: "Fun", amount: 9000 });
  });
  it("builds the emergency fund over 12 months", () => {
    const [a] = actionPlan({ ...base, liquidMinor: 100_000 });
    expect(a).toEqual({
      kind: "emergencyFund",
      priority: 70,
      params: { amount: 167000, months: 3, target: 2_100_000 },
    });
  });
  it("shows how cutting a category reaches a goal earlier", () => {
    const plan = actionPlan({
      ...base,
      topVariableCategory: { name: "Delivery", monthlyMinor: 100_000 },
      goals: [{ name: "Trip", remainingMinor: 120_000, targetDate: "2027-03-01", suggestedMonthlyMinor: 10_000 }],
    });
    // 12 months now; with 15,000 more per month: ceil(120000 / 25000) = 5 → 7 months earlier.
    expect(plan[0]).toEqual({
      kind: "goalFaster",
      priority: 60,
      params: { category: "Delivery", amount: 15000, goal: "Trip", months: 7 },
    });
  });
  it("falls back to the goal pace and flags low savings and card usage", () => {
    const plan = actionPlan({
      ...base,
      monthlyExpenseMinor: 950_000,
      liquidMinor: 10_000_000,
      goals: [{ name: "Car", remainingMinor: 50_000, targetDate: "2026-08-01", suggestedMonthlyMinor: 10_000 }],
      cards: { usedMinor: 7000, limitMinor: 10000 },
    });
    expect(plan.map((a) => a.kind)).toEqual(["goalPace", "lowSavings", "cardUsage"]);
    expect(plan[1]!.params).toEqual({ amount: 50000, rate: 10 });
    expect(plan[2]!.params).toEqual({ amount: 4000, percent: 70, targetPercent: 30 });
  });
  it("keeps at most five", () => {
    const plan = actionPlan({
      ...base,
      endOfMonthMinor: -1,
      liquidMinor: 0,
      monthlyExpenseMinor: 2_000_000,
      overBudget: [
        { category: "A", overMinor: 1 },
        { category: "B", overMinor: 2 },
      ],
      cards: { usedMinor: 9, limitMinor: 10 },
      goals: [{ name: "G", remainingMinor: 10, targetDate: "2026-05-01", suggestedMonthlyMinor: 5 }],
    });
    expect(plan).toHaveLength(5);
  });
});
