import { MIN_REMIND_MINUTES } from "./schemas";

const STEP_MS = 15 * 60_000;

/** `YYYY-MM-DDTHH:MM` for a moment as read on a clock in `timeZone` (for `<input type="datetime-local">`). */
export function localInputValue(at: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** The next quarter hour at least `minutes` from `now` (reminders go out on a 15-minute schedule). */
export function nextQuarterHour(now: Date, minutes: number): Date {
  return new Date(Math.ceil((now.getTime() + minutes * 60_000) / STEP_MS) * STEP_MS);
}

/** Earliest and suggested values for a custom reminder time, in the household time zone. */
export function customDefaults(now: Date, timeZone: string) {
  return {
    min: localInputValue(nextQuarterHour(now, MIN_REMIND_MINUTES), timeZone),
    suggested: localInputValue(nextQuarterHour(now, 60), timeZone),
  };
}
