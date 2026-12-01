import { addMonths, daysBetween, monthEnd } from "@/lib/dates";

/**
 * Balance forecast. Known future money (recurring rules, future installments)
 * is added on its date; everything else follows the average daily variable
 * net of the history window. The band widens with the square root of time
 * (daily variable net treated as independent days): an 80% interval.
 */
export const FORECAST_MONTHS = 6;
export const BAND_Z = 1.28;

export type ScheduledFlow = { day: string; amountMinor: number };

export type ForecastInput = {
  today: string;
  balanceMinor: number;
  /** Signed: income positive, expense negative. Only days after today count. */
  scheduled: ScheduledFlow[];
  /** Variable income − variable expense per day of the history window. */
  dailyVariableNet: number[];
  months?: number;
};

export type ForecastPoint = { day: string; expectedMinor: number; lowMinor: number; highMinor: number };

export type Forecast = {
  points: ForecastPoint[];
  endOfMonth: ForecastPoint;
  averageDailyNetMinor: number;
  dailyStdDevMinor: number;
};

export function mean(values: number[]): number {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
}

export function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  return Math.sqrt(values.reduce((s, v) => s + (v - m) ** 2, 0) / (values.length - 1));
}

export function forecast(input: ForecastInput): Forecast {
  const months = input.months ?? FORECAST_MONTHS;
  const avg = mean(input.dailyVariableNet);
  const sd = stdDev(input.dailyVariableNet);
  const future = input.scheduled.filter((s) => s.day > input.today).sort((a, b) => a.day.localeCompare(b.day));

  const pointAt = (day: string): ForecastPoint => {
    const t = Math.max(0, daysBetween(input.today, day));
    const scheduled = future.filter((s) => s.day <= day).reduce((sum, s) => sum + s.amountMinor, 0);
    const expected = Math.round(input.balanceMinor + scheduled + avg * t);
    const spread = Math.round(BAND_Z * sd * Math.sqrt(t));
    return { day, expectedMinor: expected, lowMinor: expected - spread, highMinor: expected + spread };
  };

  const points = [pointAt(input.today)];
  for (let m = 0; m <= months; m++) {
    const end = monthEnd(addMonths(input.today, m));
    if (end > input.today) points.push(pointAt(end));
  }
  return {
    points,
    endOfMonth: pointAt(monthEnd(input.today)),
    averageDailyNetMinor: Math.round(avg),
    dailyStdDevMinor: Math.round(sd),
  };
}
