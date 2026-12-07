import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import type { COLOR_KEYS } from "@/db/schema";
import { addMonths, monthStart } from "@/lib/dates";
import { achievements, type Achievement } from "./achievements";
import { evaluateChallenge, type ChallengeKind, type ChallengeResult, type DayFacts } from "./challenges";
import { recentDays, streakFrom, type Streak } from "./streak";

export type ChallengeView = ChallengeResult & {
  id: string;
  kind: ChallengeKind;
  month: string;
  target: number | null;
  category: { id: string; name: string; icon: string; color: (typeof COLOR_KEYS)[number] } | null;
};

export type ExpenseCategory = { id: string; name: string; icon: string; color: (typeof COLOR_KEYS)[number] };

export type Engagement = {
  streak: Streak;
  /** Last 7 days, oldest first, for the streak strip. */
  week: Array<{ day: string; logged: boolean }>;
  /** Challenges of the current month. */
  current: ChallengeView[];
  /** Finished challenges, newest first. */
  past: ChallengeView[];
  achievements: Achievement[];
  /** Spending of last month, for the "spend less than last month" challenge. */
  previousMonthSpentMinor: number;
  /** Top-level expense categories, for the "a month without X" challenge. */
  categories: ExpenseCategory[];
};

type Household = { id: string; timezone: string };

type ChallengeRow = {
  id: string;
  kind: ChallengeKind;
  month: string;
  target: number | null;
  started_on: string;
  category_id: string | null;
  category_name: string | null;
  category_icon: string | null;
  category_color: ExpenseCategory["color"] | null;
};

/**
 * Streak, challenges and achievements for the signed-in user in one household.
 * Everything is read under RLS, so entries other members keep private do not
 * count for this viewer.
 */
export async function loadEngagement(claims: JwtClaims, household: Household, today: string): Promise<Engagement> {
  const tz = household.timezone;
  const hh = household.id;
  const thisMonth = monthStart(today);

  return withRls(claims, async (tx) => {
    const [loggedRows, challengeRows, categoryRows, [stats]] = await Promise.all([
      // Days the viewer logged something by hand (recurring posts are automatic).
      tx.execute<{ d: string }>(sql`
        select distinct (t.created_at at time zone ${tz})::date::text as d
        from public.transactions t
        where t.household_id = ${hh} and t.created_by = ${claims.sub}
          and t.deleted_at is null and t.recurring_rule_id is null
      `),
      tx.execute<ChallengeRow>(sql`
        select c.id, c.kind, c.month::text as month, c.target,
               (c.created_at at time zone ${tz})::date::text as started_on,
               c.category_id, cat.name as category_name, cat.icon as category_icon, cat.color as category_color
        from public.challenges c
        left join public.categories cat on cat.id = c.category_id
        where c.household_id = ${hh}
        order by c.month desc, c.created_at
      `),
      tx.execute<{
        id: string;
        name: string;
        icon: string;
        color: ExpenseCategory["color"];
        parent_id: string | null;
      }>(sql`
        select id, name, icon, color, parent_id from public.categories
        where household_id = ${hh} and kind = 'expense' and archived_at is null
        order by sort_order, name
      `),
      tx.execute<{
        entries: number;
        members: number;
        goals_done: number;
        settlements: number;
        budgets: number;
        black_months: number;
      }>(sql`
        select
          (select count(*)::int from public.transactions where household_id = ${hh} and deleted_at is null) as entries,
          (select count(*)::int from public.household_members where household_id = ${hh}) as members,
          (select count(*)::int from public.goals where household_id = ${hh} and completed_at is not null) as goals_done,
          (select count(*)::int from public.settlements where household_id = ${hh}) as settlements,
          (select count(*)::int from public.budgets where household_id = ${hh} and amount_minor > 0) as budgets,
          (select count(*)::int from (
             select date_trunc('month', occurred_on) as m
             from public.transactions
             where household_id = ${hh} and deleted_at is null and not awaiting_receipt and occurred_on < ${thisMonth}::date
             group by 1
             having sum(amount_minor) filter (where type = 'income') > coalesce(sum(amount_minor) filter (where type = 'expense'), 0)
               and count(*) filter (where type = 'expense') > 0
          ) x) as black_months
      `),
    ]);

    // Facts per day from the month before the oldest challenge on.
    const oldest = challengeRows.reduce((m, c) => (c.month < m ? c.month : m), thisMonth);
    const since = addMonths(oldest, -1);
    const dayRows = await tx.execute<{ d: string; category_id: string | null; spent: string; logged: boolean }>(sql`
      select d::text as d, category_id, sum(spent)::bigint as spent, bool_or(logged) as logged from (
        select t.occurred_on as d, t.category_id, t.amount_minor as spent, false as logged
        from public.transactions t
        where t.household_id = ${hh} and t.deleted_at is null and t.type = 'expense' and t.occurred_on >= ${since}::date
        union all
        select (t.created_at at time zone ${tz})::date, null, 0, true
        from public.transactions t
        where t.household_id = ${hh} and t.deleted_at is null and t.recurring_rule_id is null
          and t.created_at >= (${since}::date - 1)
      ) x
      group by d, category_id
    `);

    const parentOf = new Map(categoryRows.map((c) => [c.id, c.parent_id]));
    const factsFor = (categoryId: string | null): DayFacts[] => {
      const byDay = new Map<string, DayFacts>();
      for (const r of dayRows) {
        const f = byDay.get(r.d) ?? { day: r.d, spentMinor: 0, categorySpentMinor: 0, logged: false };
        const spent = Number(r.spent);
        f.spentMinor += spent;
        if (categoryId && r.category_id && (r.category_id === categoryId || parentOf.get(r.category_id) === categoryId))
          f.categorySpentMinor += spent;
        f.logged ||= r.logged;
        byDay.set(r.d, f);
      }
      return [...byDay.values()];
    };
    const allDays = factsFor(null);
    const spentIn = (month: string) => {
      const end = addMonths(month, 1);
      return allDays.filter((d) => d.day >= month && d.day < end).reduce((s, d) => s + d.spentMinor, 0);
    };

    const views: ChallengeView[] = challengeRows.map((c) => ({
      id: c.id,
      kind: c.kind,
      month: c.month,
      target: c.target,
      category:
        c.category_id && c.category_name
          ? {
              id: c.category_id,
              name: c.category_name,
              icon: c.category_icon ?? "tag",
              color: c.category_color ?? "slate",
            }
          : null,
      ...evaluateChallenge({
        kind: c.kind,
        month: c.month,
        startedOn: c.started_on,
        target: c.target,
        today,
        days: c.kind === "no_category" ? factsFor(c.category_id) : allDays,
        previousMonthSpentMinor: spentIn(addMonths(c.month, -1)),
      }),
    }));

    const loggedDays = loggedRows.map((r) => r.d);
    const streak = streakFrom(loggedDays, today);
    const current = views.filter((v) => v.month === thisMonth);
    const past = views.filter((v) => v.month < thisMonth);
    const won = views.filter((v) => v.status === "won").length;

    return {
      streak,
      week: recentDays(loggedDays, today),
      current,
      past,
      achievements: achievements({
        entries: stats?.entries ?? 0,
        members: stats?.members ?? 1,
        bestStreak: streak.best,
        goalsDone: stats?.goals_done ?? 0,
        challengesWon: won,
        blackMonths: stats?.black_months ?? 0,
        settlements: stats?.settlements ?? 0,
        budgets: stats?.budgets ?? 0,
      }),
      previousMonthSpentMinor: spentIn(addMonths(thisMonth, -1)),
      categories: categoryRows
        .filter((c) => c.parent_id === null)
        .map(({ id, name, icon, color }) => ({ id, name, icon, color })),
    };
  });
}
