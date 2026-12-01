import { addDays, addMonths } from "@/lib/dates";

export const FREQUENCIES = ["weekly", "monthly", "yearly"] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export type Schedule = {
  frequency: Frequency;
  /** Every N weeks/months/years. */
  intervalCount: number;
  startOn: string;
  endOn: string | null;
};

/**
 * Date of the n-th occurrence (n = 0 is the start). Always computed from the
 * start date so month-end rules do not drift (Jan 31, Feb 28, Mar 31). The
 * Postgres function `private.recurrence_date` implements the same rule.
 */
export function occurrenceDate(schedule: Schedule, n: number): string {
  const step = schedule.intervalCount * n;
  switch (schedule.frequency) {
    case "weekly":
      return addDays(schedule.startOn, 7 * step);
    case "monthly":
      return addMonths(schedule.startOn, step);
    case "yearly":
      return addMonths(schedule.startOn, 12 * step);
  }
}

/**
 * Occurrences from index `fromIndex` that fall on or before `until`
 * (and before the end date), at most `limit`.
 */
export function occurrencesUntil(schedule: Schedule, fromIndex: number, until: string, limit = 60): string[] {
  const out: string[] = [];
  for (let n = fromIndex; out.length < limit; n++) {
    const day = occurrenceDate(schedule, n);
    if (day > until || (schedule.endOn && day > schedule.endOn)) break;
    out.push(day);
  }
  return out;
}
