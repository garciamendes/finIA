import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import { loadEngagement } from "@/features/engagement/queries";
import { buildRecap, recapRange, yearBefore, type Recap } from "./recap";

type Household = { id: string; timezone: string };

/** Calendar year of the household's first entry, or null when it has none. */
export async function firstEntryYear(claims: JwtClaims, householdId: string): Promise<number | null> {
  const [row] = await withRls(claims, (tx) =>
    tx.execute<{ day: string | null }>(sql`select public.first_entry_day(${householdId})::text as day`),
  );
  return row?.day ? Number(row.day.slice(0, 4)) : null;
}

/**
 * The year in review for one household. Totals go through the SECURITY DEFINER
 * sum functions, so other members' private entries count in them (as on the
 * insights page); anything that names a single entry is read under RLS.
 */
export async function loadRecap(claims: JwtClaims, household: Household, year: number, today: string): Promise<Recap> {
  const hh = household.id;
  const tz = household.timezone;
  const { from, to } = recapRange(year, today);
  const prevFrom = yearBefore(from);
  const prevTo = yearBefore(to);

  const [db, engagement] = await Promise.all([
    withRls(claims, async (tx) => {
      const days = await tx.execute<{ day: string; income_minor: string; expense_minor: string }>(sql`
        select day::text as day, income_minor, expense_minor
        from public.daily_flows(${hh}, ${from}::date, ${to}::date)`);
      const [previous] = await tx.execute<{ total: string | null }>(sql`
        select sum(expense_minor) as total from public.daily_flows(${hh}, ${prevFrom}::date, ${prevTo}::date)`);
      const categories = await tx.execute<{
        id: string | null;
        name: string | null;
        icon: string | null;
        color: string | null;
        spent: string;
      }>(sql`
        with totals as (
          select category_id, total_minor from public.category_totals(${hh}, ${from}::date, ${to}::date)
          where type = 'expense'
        )
        select coalesce(p.id, c.id) as id, coalesce(p.name, c.name) as name,
               coalesce(p.icon, c.icon) as icon, coalesce(p.color, c.color) as color,
               sum(t.total_minor)::bigint as spent
        from totals t
        left join public.categories c on c.id = t.category_id
        left join public.categories p on p.id = c.parent_id
        group by 1, 2, 3, 4
        order by spent desc`);
      const [biggest] = await tx.execute<{
        description: string | null;
        category: string | null;
        amount_minor: string;
        day: string;
      }>(sql`
        select t.description, c.name as category, t.amount_minor, t.occurred_on::text as day
        from public.transactions t
        left join public.categories c on c.id = t.category_id
        where t.household_id = ${hh} and t.deleted_at is null and t.type = 'expense'
          and t.occurred_on between ${from}::date and ${to}::date
        order by t.amount_minor desc, t.occurred_on
        limit 1`);
      const [counts] = await tx.execute<{ entries: number }>(sql`
        select count(*)::int as entries from public.transactions
        where household_id = ${hh} and deleted_at is null and occurred_on between ${from}::date and ${to}::date`);
      const logged = await tx.execute<{ d: string }>(sql`
        select distinct (t.created_at at time zone ${tz})::date::text as d
        from public.transactions t
        where t.household_id = ${hh} and t.created_by = ${claims.sub}
          and t.deleted_at is null and t.recurring_rule_id is null
          and (t.created_at at time zone ${tz})::date between ${from}::date and ${to}::date`);
      const goals = await tx.execute<{ name: string }>(sql`
        select name from public.goals
        where household_id = ${hh} and completed_at is not null
          and (completed_at at time zone ${tz})::date between ${from}::date and ${to}::date
        order by completed_at`);
      return { days, previous, categories, biggest, counts, logged, goals };
    }),
    loadEngagement(claims, household, today),
  ]);

  const yearPrefix = String(year).padStart(4, "0");
  return buildRecap({
    year,
    today,
    days: db.days.map((d) => ({
      day: d.day,
      incomeMinor: Number(d.income_minor),
      expenseMinor: Number(d.expense_minor),
    })),
    categories: db.categories.map((c) => ({
      id: c.id,
      name: c.name,
      icon: c.icon ?? "tag",
      color: c.color ?? "slate",
      spentMinor: Number(c.spent),
    })),
    previousExpenseMinor: db.previous?.total ? Number(db.previous.total) : null,
    biggestExpense: db.biggest
      ? {
          description: db.biggest.description,
          category: db.biggest.category,
          amountMinor: Number(db.biggest.amount_minor),
          day: db.biggest.day,
        }
      : null,
    entries: db.counts?.entries ?? 0,
    loggedDays: db.logged.map((r) => r.d),
    challengesWon: [...engagement.past, ...engagement.current].filter(
      (c) => c.status === "won" && c.month.startsWith(yearPrefix),
    ).length,
    goalsDone: db.goals.map((g) => g.name),
    achievements: engagement.achievements.map(({ id, emoji, unlocked }) => ({ id, emoji, unlocked })),
  });
}
