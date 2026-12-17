import "server-only";
import { sql } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { db, withRls, type JwtClaims } from "@/db/client";
import { loadEngagement } from "@/features/engagement/queries";
import { isSummaryDay, percentChange, previousWeek } from "@/features/engagement/weekly";
import { upcomingBills } from "@/features/recurring/queries";
import { recentIncrease } from "@/features/subscriptions/detect";
import { listSubscriptions } from "@/features/subscriptions/queries";
import { RECEIPT_REMINDER_DAYS, receiptPushStage } from "@/features/transactions/receipt";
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

/**
 * Claims for a server job reading one member's data under RLS. The job acts
 * for the member like the bank sync does (aal2); without it the `require_mfa`
 * policy hides every row of members who turned two-step verification on.
 */
function memberClaims(userId: string): JwtClaims {
  return { sub: userId, role: "authenticated", aal: "aal2" };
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
      const claims = memberClaims(target.user_id);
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

/**
 * Daily (cron), acting on Mondays in each household's time zone: last week's
 * spending against the week before, the top category, the reader's streak and
 * running challenges. Read as each user (RLS), once per user, household and week.
 */
export async function notifyWeeklySummary(now: Date = new Date()): Promise<number> {
  if (!pushConfigured()) return 0;
  const targets = await db().execute<{ user_id: string; household_id: string; timezone: string; currency: string }>(sql`
    select distinct m.user_id, m.household_id, h.timezone, h.currency
    from public.household_members m
    join public.households h on h.id = m.household_id
    join public.push_subscriptions s on s.user_id = m.user_id
    left join public.notification_preferences p on p.user_id = m.user_id
    where coalesce(p.weekly, true)
  `);
  let sent = 0;
  for (const target of targets) {
    const today = todayIn(target.timezone, now);
    if (!isSummaryDay(today)) continue;
    await safely("weekly", async () => {
      const week = previousWeek(today);
      const before = previousWeek(week.from);
      const claims = memberClaims(target.user_id);
      const [[totals], engagement] = await Promise.all([
        withRls(claims, (tx) =>
          tx.execute<{ spent: string; before: string; top: string | null; entries: number }>(sql`
            select
              coalesce(sum(t.amount_minor) filter (where t.type = 'expense' and t.occurred_on between ${week.from}::date and ${week.to}::date), 0) as spent,
              coalesce(sum(t.amount_minor) filter (where t.type = 'expense' and t.occurred_on between ${before.from}::date and ${before.to}::date), 0) as before,
              (select c.name from public.transactions x join public.categories c on c.id = x.category_id
                where x.household_id = ${target.household_id} and x.deleted_at is null and x.type = 'expense'
                  and x.occurred_on between ${week.from}::date and ${week.to}::date
                group by c.name order by sum(x.amount_minor) desc limit 1) as top,
              count(*) filter (where t.occurred_on between ${week.from}::date and ${week.to}::date)::int as entries
            from public.transactions t
            where t.household_id = ${target.household_id} and t.deleted_at is null
              and t.occurred_on between ${before.from}::date and ${week.to}::date
          `),
        ),
        loadEngagement(claims, { id: target.household_id, timezone: target.timezone }, today),
      ]);
      const spent = Number(totals?.spent ?? 0);
      const running = engagement.current.filter((c) => c.status === "active").length;
      // A quiet household with nothing going on gets no push.
      if ((totals?.entries ?? 0) === 0 && running === 0 && engagement.streak.current === 0) return;
      const change = percentChange(spent, Number(totals?.before ?? 0));
      sent += await notify({
        userIds: [target.user_id],
        kind: "weekly",
        key: `weekly:${target.household_id}:${week.from}`,
        build: async (locale) => {
          const t = await getTranslations({ locale, namespace: "push" });
          const parts = [
            change === null
              ? null
              : change <= 0
                ? t("weeklyLess", { percent: -change })
                : t("weeklyMore", { percent: change }),
            totals?.top ? t("weeklyTop", { category: totals.top }) : null,
            engagement.streak.current > 1 ? t("weeklyStreak", { count: engagement.streak.current }) : null,
            running ? t("weeklyChallenges", { count: running }) : null,
          ].filter(Boolean);
          return {
            title: t("weeklyTitle", { amount: formatMoney(spent, target.currency, locale) }),
            body: parts.length ? parts.join(" · ") : t("weeklyQuiet"),
            url: `/${locale}/challenges`,
            tag: `weekly-${target.household_id}`,
          };
        },
      });
    });
  }
  return sent;
}

/** Price rises are pushed when the higher charge is at most this old (entries are often logged late). */
export const SUBSCRIPTION_ALERT_DAYS = 14;

/**
 * Daily (cron): a detected subscription charged more than before (ADR-055).
 * Detected as each user (RLS), skipping the ones they hid; one push per
 * subscription and price rise, so it never repeats.
 */
export async function notifySubscriptionIncreases(): Promise<number> {
  if (!pushConfigured()) return 0;
  const targets = await db().execute<{ user_id: string; household_id: string; timezone: string; currency: string }>(sql`
    select distinct m.user_id, m.household_id, h.timezone, h.currency
    from public.household_members m
    join public.households h on h.id = m.household_id
    join public.push_subscriptions s on s.user_id = m.user_id
    left join public.notification_preferences p on p.user_id = m.user_id
    where coalesce(p.subscriptions, true)
  `);
  let sent = 0;
  for (const target of targets) {
    await safely("subscriptions", async () => {
      const today = todayIn(target.timezone);
      const claims = memberClaims(target.user_id);
      const subscriptions = await listSubscriptions(claims, target.household_id, today);
      for (const s of subscriptions) {
        const inc = s.hidden ? null : recentIncrease(s, today, SUBSCRIPTION_ALERT_DAYS);
        if (!inc) continue;
        sent += await notify({
          userIds: [target.user_id],
          kind: "subscriptions",
          key: `subscription:${target.household_id}:${s.key}:${inc.on}`,
          build: async (locale) => {
            const t = await getTranslations({ locale, namespace: "push" });
            const fmt = (minor: number) => formatMoney(minor, target.currency, locale);
            return {
              title: t("subscriptionUpTitle", { name: s.name }),
              body: t("subscriptionUpBody", {
                from: fmt(inc.fromMinor),
                to: fmt(inc.toMinor),
                percent: inc.percent,
                yearly: fmt((inc.toMinor - inc.fromMinor) * 12),
              }),
              url: `/${locale}/subscriptions`,
              tag: `subscription-${target.household_id}-${s.key}`,
            };
          },
        });
      }
    });
  }
  return sent;
}

/**
 * Daily (cron): "Did you receive it?" / "Did you pay it?" for scheduled income
 * and bills whose day has come and that nobody confirmed (ADR-059, ADR-061).
 * Sent to the entry's author only, once on the day (or the first run after
 * it) and once more `RECEIPT_REMINDER_DAYS` later if still unanswered. The
 * notification opens the entry with the confirm sheet.
 */
export async function notifyExpectedIncome(): Promise<number> {
  if (!pushConfigured()) return 0;
  const rows = await db().execute<{
    id: string;
    type: "income" | "expense";
    user_id: string;
    occurred_on: string;
    today: string;
    amount_minor: string;
    name: string | null;
    currency: string;
  }>(sql`
    select t.id, t.type, t.created_by as user_id, t.occurred_on::text as occurred_on,
           (now() at time zone h.timezone)::date::text as today, t.amount_minor,
           coalesce(t.description, c.name) as name, h.currency
    from public.transactions t
    join public.households h on h.id = t.household_id
    left join public.categories c on c.id = t.category_id
    left join public.notification_preferences p on p.user_id = t.created_by
    where t.awaiting_receipt and t.deleted_at is null and t.created_by is not null
      and t.occurred_on <= (now() at time zone h.timezone)::date
      and t.occurred_on > (now() at time zone h.timezone)::date - 45
      and case when t.type = 'income' then coalesce(p.incomes, true) else coalesce(p.payments, true) end
      and exists (select 1 from public.push_subscriptions s where s.user_id = t.created_by)
      and exists (select 1 from public.household_members m where m.user_id = t.created_by and m.household_id = t.household_id)
  `);
  let sent = 0;
  for (const row of rows) {
    await safely("confirmations", async () => {
      const stage = receiptPushStage(row.occurred_on, row.today, addDays(row.occurred_on, RECEIPT_REMINDER_DAYS));
      if (!stage) return;
      const income = row.type === "income";
      sent += await notify({
        userIds: [row.user_id],
        kind: income ? "incomes" : "payments",
        key: `receipt:${row.id}:${stage}`,
        build: async (locale) => {
          const t = await getTranslations({ locale, namespace: "push" });
          const amount = formatMoney(Number(row.amount_minor), row.currency, locale);
          if (income) {
            const name = row.name ?? t("receiptUnnamed");
            return {
              title: stage === "reminder" ? t("receiptReminderTitle", { name }) : t("receiptTitle", { name }),
              body: t("receiptBody", { amount }),
              url: `/${locale}/transactions/${row.id}?receive=1`,
              tag: `receipt-${row.id}`,
            };
          }
          const name = row.name ?? t("paymentUnnamed");
          return {
            title: stage === "reminder" ? t("paymentReminderTitle", { name }) : t("paymentTitle", { name }),
            body: t("paymentBody", { amount }),
            url: `/${locale}/transactions/${row.id}?pay=1`,
            tag: `receipt-${row.id}`,
          };
        },
      });
    });
  }
  return sent;
}

/** Longest notice text shown in a push; the full text is in the app. */
const NOTICE_PUSH_CHARS = 180;

/**
 * A member sent a notice (ADR-060): push it to the recipients' devices.
 * Returns how many devices got it (0 when nobody has notifications on).
 */
export async function notifyNotice(input: {
  householdId: string;
  senderId: string;
  batchId: string;
  recipients: string[];
  body: string;
}): Promise<number> {
  try {
    if (!pushConfigured()) return 0;
    const [person] = await db().execute<{ name: string }>(
      sql`select coalesce(nullif(display_name, ''), split_part(email, '@', 1)) as name from public.profiles where id = ${input.senderId}`,
    );
    const text =
      input.body.length > NOTICE_PUSH_CHARS ? `${input.body.slice(0, NOTICE_PUSH_CHARS - 1).trimEnd()}…` : input.body;
    return await notify({
      userIds: input.recipients,
      exclude: input.senderId,
      kind: "notices",
      key: `notice:${input.batchId}`,
      build: async (locale) => {
        const t = await getTranslations({ locale, namespace: "push" });
        return {
          title: t("noticeTitle", { name: person?.name ?? "?" }),
          body: text,
          url: `/${locale}/notices`,
          tag: `notice-${input.batchId}`,
        };
      },
    });
  } catch (error) {
    console.error("[push] notice failed", error);
    return 0;
  }
}

/**
 * "Remind if not seen" (ADR-060): one more push for notices still unread when
 * their reminder time has come. Each row is claimed (reminded_at set) before
 * sending, so overlapping runs never remind twice; rows of members who left
 * are claimed and skipped. `householdId` limits the sweep to one household.
 */
export async function sendNoticeReminders(householdId?: string): Promise<number> {
  const due = await db().execute<{
    batch_id: string;
    household_id: string;
    sender_id: string | null;
    recipient_id: string;
    body: string;
    still_member: boolean;
  }>(sql`
    update public.household_notices n set reminded_at = now()
    where n.id in (
      select id from public.household_notices
      where remind_at is not null and remind_at <= now() and read_at is null and reminded_at is null
        ${householdId ? sql`and household_id = ${householdId}` : sql``}
      order by remind_at
      limit 200
      for update skip locked
    )
    returning n.batch_id, n.household_id, n.sender_id, n.recipient_id, n.body,
      exists (select 1 from public.household_members m
              where m.household_id = n.household_id and m.user_id = n.recipient_id) as still_member
  `);
  if (due.length === 0 || !pushConfigured()) return 0;
  const batches = new Map<string, { senderId: string | null; body: string; recipients: string[] }>();
  for (const row of due) {
    if (!row.still_member) continue;
    const batch = batches.get(row.batch_id) ?? { senderId: row.sender_id, body: row.body, recipients: [] };
    batch.recipients.push(row.recipient_id);
    batches.set(row.batch_id, batch);
  }
  let sent = 0;
  for (const [batchId, batch] of batches) {
    await safely("notice reminder", async () => {
      const [person] = batch.senderId
        ? await db().execute<{ name: string }>(
            sql`select coalesce(nullif(display_name, ''), split_part(email, '@', 1)) as name from public.profiles where id = ${batch.senderId}`,
          )
        : [];
      const text =
        batch.body.length > NOTICE_PUSH_CHARS ? `${batch.body.slice(0, NOTICE_PUSH_CHARS - 1).trimEnd()}…` : batch.body;
      sent += await notify({
        userIds: batch.recipients,
        exclude: batch.senderId,
        kind: "notices",
        key: `notice-reminder:${batchId}`,
        build: async (locale) => {
          const t = await getTranslations({ locale, namespace: "push" });
          return {
            title: t("noticeReminderTitle", { name: person?.name ?? "?" }),
            body: text,
            url: `/${locale}/notices`,
            tag: `notice-${batchId}`,
          };
        },
      });
    });
  }
  return sent;
}
