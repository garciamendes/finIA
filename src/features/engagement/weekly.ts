import { addDays, dayToDate } from "@/lib/dates";

/** The weekly summary goes out on Mondays (household time), about last week. */
export function isSummaryDay(today: string): boolean {
  return dayToDate(today).getUTCDay() === 1;
}

/** Monday to Sunday of the week before the one `today` is in. */
export function previousWeek(today: string): { from: string; to: string } {
  const weekday = (dayToDate(today).getUTCDay() + 6) % 7; // Monday = 0
  const monday = addDays(today, -weekday);
  return { from: addDays(monday, -7), to: addDays(monday, -1) };
}

/** Whole-percent change from `before` to `now`, or null when there is nothing to compare. */
export function percentChange(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}
