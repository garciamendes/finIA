import { addMonths, daysBetween } from "@/lib/dates";

/** Whole months left until `targetDate` (at least 1; partial months count as one). */
export function monthsUntil(today: string, targetDate: string): number {
  if (targetDate <= today) return 1;
  let months = 0;
  while (addMonths(today, months) < targetDate) months++;
  return Math.max(1, months);
}

/** Monthly amount needed to reach the target by its date; null without a date or when already reached. */
export function suggestedMonthly(input: {
  today: string;
  targetMinor: number;
  savedMinor: number;
  targetDate: string | null;
}): number | null {
  const remaining = input.targetMinor - input.savedMinor;
  if (!input.targetDate || remaining <= 0) return null;
  return Math.ceil(remaining / monthsUntil(input.today, input.targetDate));
}

export function goalProgress(savedMinor: number, targetMinor: number): number {
  if (targetMinor <= 0) return 0;
  return Math.max(0, Math.min(100, Math.floor((savedMinor * 100) / targetMinor)));
}

export type GoalStatus = "active" | "paused" | "completed" | "archived" | "overdue";

export function goalStatus(input: {
  today: string;
  savedMinor: number;
  targetMinor: number;
  targetDate: string | null;
  paused: boolean;
  archived: boolean;
}): GoalStatus {
  if (input.archived) return "archived";
  if (input.savedMinor >= input.targetMinor) return "completed";
  if (input.paused) return "paused";
  if (input.targetDate && daysBetween(input.today, input.targetDate) < 0) return "overdue";
  return "active";
}
