/** Calendar day (YYYY-MM-DD) for `now` in an IANA time zone. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Adds days to a YYYY-MM-DD date (calendar math, no time zone). */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const ISO_DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Parses YYYY-MM-DD into a Date at UTC midnight (for formatting with timeZone: "UTC"). */
export function dayToDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

function parts(day: string): [number, number, number] {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return [y, m, d];
}

function pad(n: number, size = 2): string {
  return String(n).padStart(size, "0");
}

/** Number of days in a month (`month` is 1-12). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** First day of the month of `day` (YYYY-MM-01). */
export function monthStart(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/**
 * Adds calendar months, clamping the day to the target month's length
 * (Jan 31 + 1 month = Feb 28/29), like Postgres `date + interval 'n months'`.
 */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = parts(day);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${pad(year, 4)}-${pad(month)}-${pad(Math.min(d, daysInMonth(year, month)))}`;
}

/** YYYY-MM-DD for a given year, month (1-12) and day, clamped to the month's length. */
export function clampedDay(year: number, month: number, day: number): string {
  return `${pad(year, 4)}-${pad(month)}-${pad(Math.min(day, daysInMonth(year, month)))}`;
}

/** Last day of the month of `day`. */
export function monthEnd(day: string): string {
  const [y, m] = parts(day);
  return clampedDay(y, m, 31);
}

export const ISO_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((dayToDate(to).getTime() - dayToDate(from).getTime()) / 86_400_000);
}
