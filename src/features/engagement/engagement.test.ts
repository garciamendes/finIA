import { describe, expect, it } from "vitest";
import { achievements, newlyUnlocked } from "./achievements";
import { challengeWindow, evaluateChallenge, suggestCategory, type ChallengeInput, type DayFacts } from "./challenges";
import { recentDays, streakFrom } from "./streak";
import { isSummaryDay, percentChange, previousWeek } from "./weekly";

describe("streakFrom", () => {
  it("counts back from today, or from yesterday while today is still open", () => {
    const days = ["2026-12-01", "2026-12-02", "2026-12-03"];
    expect(streakFrom(days, "2026-12-03")).toEqual({ current: 3, best: 3, loggedToday: true });
    expect(streakFrom(days, "2026-12-04")).toEqual({ current: 3, best: 3, loggedToday: false });
    expect(streakFrom(days, "2026-12-05")).toEqual({ current: 0, best: 3, loggedToday: false });
  });
  it("keeps the best run across month boundaries", () => {
    const days = ["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-03", "2026-12-04"];
    expect(streakFrom(days, "2026-12-04")).toEqual({ current: 2, best: 4, loggedToday: true });
  });
  it("lists the recent days oldest first", () => {
    expect(recentDays(["2026-12-03"], "2026-12-04", 3)).toEqual([
      { day: "2026-12-02", logged: false },
      { day: "2026-12-03", logged: true },
      { day: "2026-12-04", logged: false },
    ]);
  });
});

const day = (d: string, spentMinor = 0, categorySpentMinor = 0, logged = false): DayFacts => ({
  day: d,
  spentMinor,
  categorySpentMinor,
  logged,
});
const base: Omit<ChallengeInput, "kind"> = {
  month: "2026-11-01",
  startedOn: "2026-11-01",
  target: null,
  today: "2026-11-10",
  days: [],
  previousMonthSpentMinor: 0,
};

describe("evaluateChallenge", () => {
  it("windows start on the day the challenge was picked", () => {
    expect(challengeWindow("2026-11-01", "2026-10-20")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(challengeWindow("2026-11-01", "2026-11-12")).toEqual({ from: "2026-11-12", to: "2026-11-30" });
  });

  it("no_category: counts clean days, loses on a slip, wins at month end", () => {
    const c = { ...base, kind: "no_category" as const };
    expect(evaluateChallenge(c)).toEqual({ status: "active", current: 10, goal: 30 });
    expect(evaluateChallenge({ ...c, days: [day("2026-11-05", 3000, 3000)] }).status).toBe("lost");
    // Spending before the challenge started does not count.
    expect(evaluateChallenge({ ...c, startedOn: "2026-11-06", days: [day("2026-11-05", 3000, 3000)] })).toEqual({
      status: "active",
      current: 5,
      goal: 25,
    });
    expect(evaluateChallenge({ ...c, today: "2026-12-01", days: [day("2026-11-05", 3000, 0)] })).toEqual({
      status: "won",
      current: 30,
      goal: 30,
    });
  });

  it("spend_less: tracks spending against last month", () => {
    const c = { ...base, kind: "spend_less" as const, previousMonthSpentMinor: 10_000 };
    expect(evaluateChallenge({ ...c, days: [day("2026-11-02", 4000)] })).toEqual({
      status: "active",
      current: 4000,
      goal: 10_000,
    });
    expect(evaluateChallenge({ ...c, days: [day("2026-11-02", 10_000)] }).status).toBe("lost");
    expect(evaluateChallenge({ ...c, today: "2026-12-02", days: [day("2026-11-02", 9_999)] }).status).toBe("won");
    // Future-dated entries do not count yet.
    expect(evaluateChallenge({ ...c, days: [day("2026-11-20", 20_000)] }).status).toBe("active");
  });

  it("no_spend_days: wins as soon as the target is met, loses when it can't be", () => {
    const c = { ...base, kind: "no_spend_days" as const, target: 5 };
    const busy = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => day(`2026-11-${String(from + i).padStart(2, "0")}`, 100));
    expect(evaluateChallenge({ ...c, days: busy(1, 6) })).toEqual({ status: "active", current: 3, goal: 5 });
    expect(evaluateChallenge({ ...c, days: [] })).toEqual({ status: "won", current: 5, goal: 5 });
    expect(evaluateChallenge({ ...c, today: "2026-11-27", days: busy(1, 26) }).status).toBe("lost");
    expect(evaluateChallenge({ ...c, today: "2026-11-26", days: busy(1, 25) }).status).toBe("active");
  });

  it("daily_log: every finished day needs an entry", () => {
    const c = { ...base, kind: "daily_log" as const, startedOn: "2026-11-08" };
    const logged = (d: string) => day(d, 0, 0, true);
    expect(evaluateChallenge({ ...c, days: [logged("2026-11-08"), logged("2026-11-09")] })).toEqual({
      status: "active",
      current: 2,
      goal: 23,
    });
    expect(evaluateChallenge({ ...c, days: [logged("2026-11-08")] }).status).toBe("lost");
  });
});

describe("suggestCategory", () => {
  it("prefers delivery, then eating out", () => {
    const cats = [
      { id: "1", name: "Mercado" },
      { id: "2", name: "Restaurantes" },
      { id: "3", name: "Delivery" },
    ];
    expect(suggestCategory(cats)?.id).toBe("3");
    expect(suggestCategory(cats.slice(0, 2))?.id).toBe("2");
    expect(suggestCategory([{ id: "1", name: "Casa" }])).toBeUndefined();
  });
});

describe("achievements", () => {
  const stats = {
    entries: 120,
    members: 1,
    bestStreak: 8,
    goalsDone: 0,
    challengesWon: 1,
    blackMonths: 0,
    settlements: 0,
    budgets: 2,
  };
  it("unlocks from stats and caps progress at the goal", () => {
    const list = achievements(stats);
    const byId = Object.fromEntries(list.map((a) => [a.id, a]));
    expect(byId.entries100).toMatchObject({ unlocked: true, current: 100, goal: 100 });
    expect(byId.streak7?.unlocked).toBe(true);
    expect(byId.streak30).toMatchObject({ unlocked: false, current: 8 });
    expect(byId.fullHouse?.unlocked).toBe(false);
  });
  it("celebrates only what is new since the last visit", () => {
    expect(newlyUnlocked(["a", "b"], null)).toEqual([]);
    expect(newlyUnlocked(["a", "b"], ["a"])).toEqual(["b"]);
  });
});

describe("weekly", () => {
  it("runs on Mondays about the week before", () => {
    expect(isSummaryDay("2026-12-07")).toBe(true);
    expect(isSummaryDay("2026-12-06")).toBe(false);
    expect(previousWeek("2026-12-07")).toEqual({ from: "2026-11-30", to: "2026-12-06" });
    expect(previousWeek("2026-12-09")).toEqual({ from: "2026-11-30", to: "2026-12-06" });
  });
  it("compares weeks in whole percent", () => {
    expect(percentChange(80, 100)).toBe(-20);
    expect(percentChange(80, 0)).toBeNull();
  });
});
