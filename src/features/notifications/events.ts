import "server-only";
import { sql } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { db } from "@/db/client";
import { upcomingBills } from "@/features/recurring/queries";
import { addDays, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { crossedMilestones } from "@/lib/push/message";
import { householdMemberIds, notify, pushConfigured } from "@/lib/push/send";
import type { BudgetAlert } from "@/features/budgets/alerts";

/** Push failures never break the user's action; they are logged. */
async function safely(label: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (error) {
    console.error(`[push] ${label} failed`, error);
  }
}

async function household(id: string) {
  const [row] = await db().execute<{ name: string; currency: string; timezone: string }>(
    sql`select name, currency, timezone from public.households where id = ${id}`,
  );
  return row ?? null;
}

/** An entry pushed a category past 80% or 100% of its budget: tell the other members once per level and month. */
export function notifyBudgetAlert(householdId: string, actorId: string, day: string, alert: BudgetAlert) {
  return safely("budget", async () => {
    if (!pushConfigured()) return;
    const members = await householdMemberIds(householdId);
    await notify({
      userIds: members,
      exclude: actorId,
      kind: "budgets",
      key: `budget:${householdId}:${alert.categoryName}:${day.slice(0, 7)}:${alert.threshold}`,
      build: async (locale) => {
        const t = await getTranslations({ locale, namespace: "push" });
        return {
          title:
            alert.threshold === 100
              ? t("budgetOverTitle", { category: alert.categoryName })
              : t("budgetWarningTitle", { category: alert.categoryName }),
          body: t("budgetBody", { percent: alert.percent }),
          url: `/${locale}/budgets`,
          tag: `budget-${householdId}`,
        };
      },
    });
  });
}

/** Someone joined through an invite: tell the owners. */
export function notifyInviteAccepted(householdId: string, joinerId: string) {
  return safely("invite", async () => {
    if (!pushConfigured()) return;
    const [owners, hh, [person]] = await Promise.all([
      householdMemberIds(householdId, ["owner"]),
      household(householdId),
      db().execute<{ name: string }>(
        sql`select coalesce(display_name, email) as name from public.profiles where id = ${joinerId}`,
      ),
    ]);
    if (!hh) return;
    await notify({
      userIds: owners,
      exclude: joinerId,
      kind: "invites",
      key: `invite:${householdId}:${joinerId}`,
      build: async (locale) => {
        const t = await getTranslations({ locale, namespace: "push" });
        return {
          title: t("inviteTitle", { name: person?.name ?? "?" }),
          body: t("inviteBody", { household: hh.name }),
          url: `/${locale}/household`,
          tag: `invite-${householdId}`,
        };
      },
    });
  });
}

/** A contribution moved a goal past 50% or 100%: tell the other members. */
export function notifyGoalProgress(input: {
  householdId: string;
  actorId: string;
  goalId: string;
  goalName: string;
  beforePercent: number;
  afterPercent: number;
}) {
  return safely("goal", async () => {
    if (!pushConfigured()) return;
    const milestones = crossedMilestones(input.beforePercent, input.afterPercent);
    if (milestones.length === 0) return;
    const milestone = milestones[milestones.length - 1]!;
    const members = await householdMemberIds(input.householdId);
    await notify({
      userIds: members,
      exclude: input.actorId,
      kind: "goals",
      key: `goal:${input.goalId}:${milestone}`,
      build: async (locale) => {
        const t = await getTranslations({ locale, namespace: "push" });
        return {
          title:
            milestone === 100
              ? t("goalDoneTitle", { goal: input.goalName })
              : t("goalHalfTitle", { goal: input.goalName }),
          body: milestone === 100 ? t("goalDoneBody") : t("goalHalfBody", { percent: milestone }),
          url: `/${locale}/goals/${input.goalId}`,
          tag: `goal-${input.goalId}`,
        };
      },
    });
  });
}

/**
 * Daily (cron): for every user with a device and bills on, the bills due
 * tomorrow in each of their households, as one notification per household.
 * Bills are read as that user (RLS), so private rules stay private.
 */
export async function notifyUpcomingBills(): Promise<number> {
  if (!pushConfigured()) return 0;
  const targets = await db().execute<{ user_id: string; household_id: string }>(sql`
    select distinct m.user_id, m.household_id
    from public.household_members m
    join public.push_subscriptions s on s.user_id = m.user_id
    left join public.notification_preferences p on p.user_id = m.user_id
    where coalesce(p.bills, true)
  `);
  let sent = 0;
  for (const target of targets) {
    await safely("bills", async () => {
      const hh = await household(target.household_id);
      if (!hh) return;
      const tomorrow = addDays(todayIn(hh.timezone), 1);
      const claims = { sub: target.user_id, role: "authenticated" };
      const bills = (await upcomingBills(claims, target.household_id, tomorrow, 0)).filter(
        (b) => b.dueOn === tomorrow && (b.kind === "invoice" || b.type === "expense"),
      );
      if (bills.length === 0) return;
      const total = bills.reduce((s, b) => s + b.amountMinor, 0);
      sent += await notify({
        userIds: [target.user_id],
        kind: "bills",
        key: `bills:${target.household_id}:${tomorrow}`,
        build: async (locale) => {
          const t = await getTranslations({ locale, namespace: "push" });
          const names = bills.map((b) =>
            b.kind === "invoice" ? b.accountName : (b.title ?? b.category?.name ?? b.accountName),
          );
          return {
            title: t("billsTitle", { count: bills.length, amount: formatMoney(total, hh.currency, locale) }),
            body: names.slice(0, 3).join(", ") + (names.length > 3 ? "…" : ""),
            url: `/${locale}/recurring`,
            tag: `bills-${target.household_id}`,
          };
        },
      });
    });
  }
  return sent;
}
