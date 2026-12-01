import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import type { COLOR_KEYS } from "@/db/schema";
import { goalProgress, goalStatus, suggestedMonthly, type GoalStatus } from "./plan";

export type GoalSummary = {
  id: string;
  name: string;
  icon: string;
  color: (typeof COLOR_KEYS)[number];
  targetMinor: number;
  targetDate: string | null;
  savedMinor: number;
  progress: number;
  status: GoalStatus;
  suggestedMonthlyMinor: number | null;
  account: { id: string; name: string } | null;
  paused: boolean;
  archived: boolean;
  completedAt: string | null;
  /** Saved per member, largest first. */
  byMember: Array<{ userId: string | null; name: string | null; savedMinor: number }>;
};

type GoalRow = {
  id: string;
  name: string;
  icon: string;
  color: GoalSummary["color"];
  target_minor: string;
  target_date: string | null;
  account_id: string | null;
  account_name: string | null;
  paused_at: string | null;
  archived_at: string | null;
  completed_at: string | null;
  saved_minor: string;
  by_member: Array<{ user_id: string | null; name: string | null; saved_minor: number }> | null;
};

export async function listGoals(
  claims: JwtClaims,
  householdId: string,
  today: string,
  id?: string,
): Promise<GoalSummary[]> {
  const rows = await withRls(claims, (tx) =>
    tx.execute<GoalRow>(sql`
      select g.id, g.name, g.icon, g.color, g.target_minor, g.target_date::text as target_date,
             g.account_id, a.name as account_name,
             g.paused_at::text as paused_at, g.archived_at::text as archived_at, g.completed_at::text as completed_at,
             coalesce((select sum(c.amount_minor) from public.goal_contributions c where c.goal_id = g.id), 0) as saved_minor,
             (select json_agg(m order by m.saved_minor desc) from (
                select c.user_id, coalesce(p.display_name, p.email) as name, sum(c.amount_minor)::bigint as saved_minor
                from public.goal_contributions c left join public.profiles p on p.id = c.user_id
                where c.goal_id = g.id group by c.user_id, p.display_name, p.email
              ) m) as by_member
      from public.goals g
      left join public.accounts a on a.id = g.account_id
      where g.household_id = ${householdId} ${id ? sql`and g.id = ${id}` : sql``}
      order by g.archived_at nulls first, g.completed_at nulls first, g.target_date nulls last, g.created_at
    `),
  );
  return rows.map((r) => {
    const targetMinor = Number(r.target_minor);
    const savedMinor = Number(r.saved_minor);
    const paused = r.paused_at !== null;
    const archived = r.archived_at !== null;
    return {
      id: r.id,
      name: r.name,
      icon: r.icon,
      color: r.color,
      targetMinor,
      targetDate: r.target_date,
      savedMinor,
      progress: goalProgress(savedMinor, targetMinor),
      status: goalStatus({ today, savedMinor, targetMinor, targetDate: r.target_date, paused, archived }),
      suggestedMonthlyMinor:
        paused || archived ? null : suggestedMonthly({ today, targetMinor, savedMinor, targetDate: r.target_date }),
      account: r.account_id ? { id: r.account_id, name: r.account_name ?? "" } : null,
      paused,
      archived,
      completedAt: r.completed_at,
      byMember: (r.by_member ?? []).map((m) => ({
        userId: m.user_id,
        name: m.name,
        savedMinor: Number(m.saved_minor),
      })),
    };
  });
}

export type ContributionItem = {
  id: string;
  userId: string | null;
  userName: string | null;
  amountMinor: number;
  contributedOn: string;
  note: string | null;
};

export async function goalContributionsList(claims: JwtClaims, goalId: string): Promise<ContributionItem[]> {
  const rows = await withRls(claims, (tx) =>
    tx.execute<{
      id: string;
      user_id: string | null;
      user_name: string | null;
      amount_minor: string;
      contributed_on: string;
      note: string | null;
    }>(sql`
      select c.id, c.user_id, coalesce(p.display_name, p.email) as user_name, c.amount_minor,
             c.contributed_on::text as contributed_on, c.note
      from public.goal_contributions c left join public.profiles p on p.id = c.user_id
      where c.goal_id = ${goalId}
      order by c.contributed_on desc, c.created_at desc
      limit 100
    `),
  );
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    userName: r.user_name,
    amountMinor: Number(r.amount_minor),
    contributedOn: r.contributed_on,
    note: r.note,
  }));
}
