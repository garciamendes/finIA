import { addDays, addMonths, monthEnd } from "@/lib/dates";

export const FREQUENCIES = ["weekly", "monthly", "yearly"] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export type Schedule = {
  frequency: Frequency;
  /** Every N weeks/months/years. */
  intervalCount: number;
  startOn: string;
  endOn: string | null;
};

/** True when a monthly rule starting on `startOn` follows the last day of each month. */
export function isMonthEnd(startOn: string): boolean {
  return monthEnd(startOn) === startOn;
}

/**
 * Date of the n-th occurrence (n = 0 is the start). Always computed from the
 * start date so month-end rules do not drift (Jan 31, Feb 28, Mar 31). A
 * monthly rule that starts on a month's last day stays on the last day
 * (Nov 30, Dec 31, Feb 28). The Postgres function `private.recurrence_date`
 * implements the same rule.
 */
export function occurrenceDate(schedule: Schedule, n: number): string {
  const step = schedule.intervalCount * n;
  switch (schedule.frequency) {
    case "weekly":
      return addDays(schedule.startOn, 7 * step);
    case "monthly":
      return isMonthEnd(schedule.startOn)
        ? monthEnd(addMonths(schedule.startOn.slice(0, 8) + "01", step))
        : addMonths(schedule.startOn, step);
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

/** Message key for how a rule repeats ("every.<key>"). */
export function repeatKey(rule: Pick<Schedule, "frequency" | "startOn">): Frequency | "monthEnd" {
  return rule.frequency === "monthly" && isMonthEnd(rule.startOn) ? "monthEnd" : rule.frequency;
}
