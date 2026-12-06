import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import { addDays, daysBetween } from "@/lib/dates";

/** History used for the everyday spending pace: the last 90 days, or since the first entry. */
export const PACE_WINDOW_DAYS = 90;

export type SpendingPace = {
  /** Average everyday cash spending per day. */
  dailyMinor: number;
  /** Days of history the average uses (0 when the household has no entries yet). */
  days: number;
};

/**
 * Everyday spending that leaves cash (one-off expenses on accounts that are
 * not credit cards), averaged per day over the window (ADR-051).
 */
export async function spendingPace(claims: JwtClaims, householdId: string, today: string): Promise<SpendingPace> {
  return withRls(claims, async (tx) => {
    const [first] = await tx.execute<{ day: string | null }>(
      sql`select public.first_entry_day(${householdId})::text as day`,
    );
    if (!first?.day || first.day > today) return { dailyMinor: 0, days: 0 };
    let from = addDays(today, -(PACE_WINDOW_DAYS - 1));
    if (first.day > from) from = first.day;
    const [row] = await tx.execute<{ total: string }>(
      sql`select public.variable_cash_spending(${householdId}, ${from}::date, ${today}::date)::text as total`,
    );
    const days = daysBetween(from, today) + 1;
    return { dailyMinor: Math.round(Number(row?.total ?? 0) / days), days };
  });
}
