import type { CHALLENGE_KINDS } from "@/db/schema";
import { addDays, daysBetween, monthEnd } from "@/lib/dates";

export type ChallengeKind = (typeof CHALLENGE_KINDS)[number];

export const CHALLENGE_EMOJI: Record<ChallengeKind, string> = {
  no_category: "🥡",
  spend_less: "📉",
  no_spend_days: "🧘",
  daily_log: "📝",
};

/** Choices offered for "N days without spending". */
export const NO_SPEND_TARGETS = [5, 8, 12] as const;
export const DEFAULT_NO_SPEND_TARGET = 8;

/** One day of the month with spending (minor units) and whether anything was logged that day. */
export type DayFacts = { day: string; spentMinor: number; categorySpentMinor: number; logged: boolean };

export type ChallengeInput = {
  kind: ChallengeKind;
  /** First day of the challenge month. */
  month: string;
  /** Local day the challenge was started; days before it do not count. */
  startedOn: string;
  target: number | null;
  today: string;
  /** Days of the month that had spending or a logged entry (others had neither). */
  days: DayFacts[];
  /** Total spent in the previous month (spend_less). */
  previousMonthSpentMinor: number;
};

export type ChallengeStatus = "active" | "won" | "lost";

/** `current` of `goal` drives the progress bar; units depend on the kind (days, or money for spend_less). */
export type ChallengeResult = { status: ChallengeStatus; current: number; goal: number };

/** First and last day a challenge counts: from the day it started (or the 1st) to the month's end. */
export function challengeWindow(month: string, startedOn: string): { from: string; to: string } {
  const to = monthEnd(month);
  const from = startedOn > month ? (startedOn > to ? to : startedOn) : month;
  return { from, to };
}

/** Pure scoring of a challenge from the month's facts. */
export function evaluateChallenge(input: ChallengeInput): ChallengeResult {
  const { from, to } = challengeWindow(input.month, input.startedOn);
  const over = input.today > to;
  const inWindow = input.days.filter((d) => d.day >= from && d.day <= to);
  const length = daysBetween(from, to) + 1;
  // Days of the window already lived (today included while the month runs).
  const lived = over ? length : input.today < from ? 0 : daysBetween(from, input.today) + 1;

  switch (input.kind) {
    case "no_category": {
      const slipped = inWindow.some((d) => d.day <= input.today && d.categorySpentMinor > 0);
      if (slipped) return { status: "lost", current: 0, goal: length };
      return { status: over ? "won" : "active", current: lived, goal: length };
    }
    case "spend_less": {
      const goal = input.previousMonthSpentMinor;
      const spent = input.days
        .filter((d) => d.day >= input.month && d.day <= to && d.day <= input.today)
        .reduce((s, d) => s + d.spentMinor, 0);
      // Spending only goes up, so reaching last month's total settles it.
      if (spent >= goal && (spent > 0 || over)) return { status: "lost", current: spent, goal };
      return { status: over ? "won" : "active", current: spent, goal };
    }
    case "no_spend_days": {
      const goal = input.target ?? 1;
      const spendDays = new Set(inWindow.filter((d) => d.spentMinor > 0).map((d) => d.day));
      // Only finished days count; today can still get an expense.
      const lastDone = over ? to : addDays(input.today, -1);
      let clean = 0;
      for (let d = from; d <= lastDone && d <= to; d = addDays(d, 1)) if (!spendDays.has(d)) clean++;
      if (clean >= goal) return { status: "won", current: goal, goal };
      const left = over ? 0 : daysBetween(input.today < from ? from : input.today, to) + 1;
      return { status: clean + left < goal ? "lost" : "active", current: clean, goal };
    }
    case "daily_log": {
      const logged = new Set(inWindow.filter((d) => d.logged).map((d) => d.day));
      const lastDone = over ? to : addDays(input.today, -1);
      for (let d = from; d <= lastDone && d <= to; d = addDays(d, 1)) {
        if (!logged.has(d)) return { status: "lost", current: logged.size, goal: length };
      }
      return { status: over ? "won" : "active", current: logged.size, goal: length };
    }
  }
}

/** Picks the category most likely to be "delivery / eating out" for the default challenge. */
export function suggestCategory<T extends { id: string; name: string }>(categories: T[]): T | undefined {
  const score = (name: string) => {
    const n = name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    if (/delivery|ifood|rappi|uber ?eats/.test(n)) return 3;
    if (/restaura|lanche|fast ?food|takeout|take-out|eating out|comer fora/.test(n)) return 2;
    if (/bar|cafe|padaria|alimenta|food|dining/.test(n)) return 1;
    return 0;
  };
  let best: T | undefined;
  let bestScore = 0;
  for (const c of categories) {
    const s = score(c.name);
    if (s > bestScore) [best, bestScore] = [c, s];
  }
  return best;
}
