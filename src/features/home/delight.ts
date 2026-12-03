import type { MonthSummary } from "./month-summary";

export type DayPart = "morning" | "afternoon" | "evening";

/** Part of the day in a time zone, for the home greeting (5-12 morning, 12-18 afternoon, else evening). */
export function dayPart(timeZone: string, now: Date = new Date()): DayPart {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" })
      .formatToParts(now)
      .find((p) => p.type === "hour")?.value ?? 12,
  );
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "evening";
}

export type MonthMood = "fresh" | "tight" | "allPaid" | "onTrack";

/**
 * One-word vibe of the month for the home card. Driven by the same numbers the
 * card shows, so it never contradicts them.
 */
export function monthMood(s: MonthSummary): MonthMood {
  if (s.leftMinor < 0) return "tight";
  if (s.spentMinor === 0 && s.toPayMinor === 0) return "fresh";
  if (s.toPayMinor === 0) return "allPaid";
  return "onTrack";
}

/** Short cheers shown under the "saved" toast of a quick entry (message keys in `quickEntry.cheers`). */
export const CHEERS = {
  expense: ["bye", "noted", "inControl", "everyCent"],
  income: ["cashIn", "moreComing", "niceOne"],
  transfer: ["moved"],
} as const;

export type CheerKey = (typeof CHEERS)[keyof typeof CHEERS][number];

/** A random cheer for an entry type; `random` is injectable for tests. */
export function pickCheer(type: keyof typeof CHEERS, random: () => number = Math.random): CheerKey {
  const list = CHEERS[type];
  return list[Math.min(list.length - 1, Math.floor(random() * list.length))]!;
}
