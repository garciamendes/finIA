import { addDays, daysBetween, monthEnd } from "@/lib/dates";
import type { DueItem } from "./month-summary";

/** A coming item with where it comes from, so the forecast can split bills from card bills. */
export type ForecastItem = DueItem & { kind: "rule" | "invoice" | "entry" };

export type ForecastDay = { day: string; balanceMinor: number };

export type MonthForecast = {
  /** The month's last day. */
  endOn: string;
  /** Cash today (accounts that are not credit cards). */
  startMinor: number;
  /** Recurring bills and scheduled expenses due until the month's end (overdue ones too). */
  billsMinor: number;
  /** Card bills due until the month's end (overdue ones too). */
  invoicesMinor: number;
  /** Income still expected this month. */
  incomeMinor: number;
  /** Average everyday cash spending per day, from history. */
  dailySpendMinor: number;
  /** Days left after today. */
  daysLeft: number;
  /** Everyday spending expected for the days left. */
  everydayMinor: number;
  /** Cash expected on the month's last day. */
  endMinor: number;
  /** Expected cash at the end of each day, today to the month's last day. */
  days: ForecastDay[];
  /** Lowest point of `days` (the first day it is reached). */
  low: ForecastDay;
};

/**
 * Where cash should land on the month's last day (ADR-051). Starts from cash
 * today, takes out each bill and card bill on its due date (overdue ones
 * today), adds expected income on its date, and spends the household's
 * average everyday cash spending on each day after today. Card purchases
 * never count here: they reach cash through the card bill.
 */
export function monthForecast(input: {
  today: string;
  liquidMinor: number;
  upcoming: ForecastItem[];
  dailySpendMinor: number;
}): MonthForecast {
  const endOn = monthEnd(input.today);
  const daysLeft = Math.max(0, daysBetween(input.today, endOn));
  const daily = Math.max(0, input.dailySpendMinor);
  const byDay = new Map<string, number>();
  let billsMinor = 0;
  let invoicesMinor = 0;
  let incomeMinor = 0;
  for (const item of input.upcoming) {
    if (item.dueOn > endOn || item.direction === "none") continue;
    const on = item.dueOn < input.today ? input.today : item.dueOn;
    if (item.direction === "in") incomeMinor += item.amountMinor;
    else if (item.kind === "invoice") invoicesMinor += item.amountMinor;
    else billsMinor += item.amountMinor;
    const signed = item.direction === "in" ? item.amountMinor : -item.amountMinor;
    byDay.set(on, (byDay.get(on) ?? 0) + signed);
  }

  const days: ForecastDay[] = [];
  let known = input.liquidMinor;
  for (let i = 0; i <= daysLeft; i++) {
    const day = addDays(input.today, i);
    known += byDay.get(day) ?? 0;
    days.push({ day, balanceMinor: known - Math.round(daily * i) });
  }
  const low = days.reduce((min, d) => (d.balanceMinor < min.balanceMinor ? d : min), days[0]!);
  const everydayMinor = Math.round(daily * daysLeft);
  return {
    endOn,
    startMinor: input.liquidMinor,
    billsMinor,
    invoicesMinor,
    incomeMinor,
    dailySpendMinor: Math.round(daily),
    daysLeft,
    everydayMinor,
    endMinor: input.liquidMinor - billsMinor - invoicesMinor + incomeMinor - everydayMinor,
    days,
    low,
  };
}

/**
 * Points of a small line chart (viewBox 0 0 width height) for the forecast
 * days. When cash goes below zero, zero joins the range and gets a line.
 */
export function forecastPath(
  days: ForecastDay[],
  width: number,
  height: number,
): { line: string; zeroY: number | null; x: (i: number) => number; y: (minor: number) => number } {
  const values = days.map((d) => d.balanceMinor);
  const min = Math.min(...values);
  const max = Math.max(...values, min < 0 ? 0 : min);
  const span = max - min || 1;
  const pad = 4;
  const x = (i: number) => (days.length > 1 ? (i / (days.length - 1)) * width : width / 2);
  const y = (minor: number) => pad + ((max - minor) / span) * (height - pad * 2);
  const line = days.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(d.balanceMinor).toFixed(1)}`).join(" ");
  return { line, zeroY: min < 0 ? y(0) : null, x, y };
}
