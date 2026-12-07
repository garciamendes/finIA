import { AlertTriangle, BarChart3, ChevronRight, Fingerprint, Users, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { DiscreetToggle } from "@/features/discreet/components/discreet-toggle";
import { Button } from "@/components/ui/button";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { Celebrations } from "@/features/engagement/components/celebrations";
import { HomeChallenges } from "@/features/engagement/components/home-challenges";
import { StreakChip } from "@/features/engagement/components/streak-card";
import { loadEngagement } from "@/features/engagement/queries";
import { DueSoon } from "@/features/home/components/due-soon";
import { MonthBills } from "@/features/home/components/month-bills";
import { MonthSummaryCard } from "@/features/home/components/month-summary-card";
import { monthForecast } from "@/features/home/month-forecast";
import { spendingPace } from "@/features/home/queries";
import { dayPart, type DayPart } from "@/features/home/delight";
import { pickDueSoon } from "@/features/home/due-soon";
import { cashRunway, monthSummary } from "@/features/home/month-summary";
import { getCurrentHousehold, listMembers } from "@/features/households/queries";
import { HomeNotices } from "@/features/notices/components/home-notices";
import { NoticesBell } from "@/features/notices/components/notices-bell";
import { listReceivedNotices, unreadNoticeCount } from "@/features/notices/queries";
import { loadInsights } from "@/features/insights/queries";
import { RecapBanner } from "@/features/recap/components/recap-banner";
import { recapBannerYear } from "@/features/recap/recap";
import { mergeUpcoming, type UpcomingEntry } from "@/features/recurring/components/upcoming-list";
import { postDueRecurring, upcomingBills, type UpcomingBill } from "@/features/recurring/queries";
import { HomeTabs } from "@/features/tabs/components/home-tabs";
import { listTabs } from "@/features/tabs/queries";
import { HomeReceipts } from "@/features/transactions/components/home-receipts";
import { PendingList } from "@/features/transactions/components/pending-list";
import { TransactionRow } from "@/features/transactions/components/transaction-row";
import { listMonthBillsPosted, listTransactions, listUpcomingTransactions } from "@/features/transactions/queries";
import { getMyProfile } from "@/features/profile/queries";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth/session";
import { initLocale } from "@/i18n/server";
import { addDays, monthEnd, monthStart, todayIn } from "@/lib/dates";
import { can } from "@/lib/permissions/capabilities";

const GREETING = {
  morning: "greetingMorning",
  afternoon: "greetingAfternoon",
  evening: "greetingEvening",
} as const satisfies Record<DayPart, string>;
const GREETING_EMOJI: Record<DayPart, string> = { morning: "☀️", afternoon: "👋", evening: "🌙" };

/** Days ahead the home page looks for bills (this month, plus a peek at the next). */
const UPCOMING_HOME_DAYS = 31;
const DUE_HOME_ROWS = 8;
const LATER_HOME_ROWS = 3;
const PAID_HOME_ROWS = 6;
const HOME_NOTICES = 3;

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("home");
  const user = await requireUser(locale);
  const [profile, { current }] = await Promise.all([getMyProfile(user.claims), getCurrentHousehold(user)]);
  const name = profile?.displayName;

  if (!current) {
    return (
      <>
        <h1 className="text-xl font-semibold tracking-tight">{name ? t("greeting", { name }) : t("greetingNoName")}</h1>
        <EmptyState
          icon={Users}
          title={t("noHouseholdTitle")}
          description={t("noHouseholdDescription")}
          action={
            <Button asChild>
              <Link href="/households/new">{t("createHousehold")}</Link>
            </Button>
          }
        />
      </>
    );
  }

  // Catch up on recurring entries the daily cron has not posted yet (viewers cannot create entries).
  if (can(current.role, "transactions.create")) await postDueRecurring(user.claims, current.id);
  const today = todayIn(current.timezone);
  const part = dayPart(current.timezone);
  const lastDay = monthEnd(today);
  const [accounts, recent, scheduled, dueBills, insights, paid, engagement, pace, tabs, unreadNotices, members] =
    await Promise.all([
      listAccounts(user.claims, current.id),
      listTransactions(user.claims, current.id, {}, null, 5),
      // Card purchases are already in the card bill below.
      listUpcomingTransactions(user.claims, current.id, 20, { excludeCards: true }),
      upcomingBills(user.claims, current.id, today, UPCOMING_HOME_DAYS),
      loadInsights(user.claims, current, today),
      listMonthBillsPosted(user.claims, current.id, monthStart(today), today, PAID_HOME_ROWS),
      loadEngagement(user.claims, current, today),
      spendingPace(user.claims, current.id, today),
      listTabs(user.claims, current.id, today),
      unreadNoticeCount(user.claims, current.id),
      listMembers(user.claims, current.id),
    ]);
  // Notices from other members not seen yet (ADR-060).
  const newNotices = unreadNotices
    ? (await listReceivedNotices(user.claims, current.id, 10)).filter((n) => !n.readAt).slice(0, HOME_NOTICES)
    : [];
  // Rule occurrences, card bills and entries already typed in with a future date.
  const until = addDays(today, UPCOMING_HOME_DAYS);
  const items = mergeUpcoming(
    dueBills,
    scheduled.filter((e) => e.occurredOn <= until),
  ).map((bill) => ({ bill, direction: direction(bill) }));
  const outgoing = items.filter((i) => i.direction === "out").map((i) => i.bill);
  const dueThisMonth = outgoing.filter((b) => b.dueOn <= lastDay);
  const dueLater = outgoing.filter((b) => b.dueOn > lastDay);
  const dueSoon = pickDueSoon(outgoing, today);
  const dueItems = items.map((i) => ({
    dueOn: i.bill.dueOn,
    amountMinor: i.bill.kind === "entry" ? i.bill.item.amountMinor : i.bill.amountMinor,
    direction: i.direction,
    kind: i.bill.kind,
  }));
  const summary = monthSummary({
    today,
    liquidMinor: insights.liquidMinor,
    spentMinor: insights.months.at(-1)?.expenseMinor ?? 0,
    upcoming: dueItems,
  });
  const forecast = monthForecast({
    today,
    liquidMinor: insights.liquidMinor,
    upcoming: dueItems,
    dailySpendMinor: pace.dailyMinor,
  });
  const runway = cashRunway({
    today,
    liquidMinor: insights.liquidMinor,
    upcoming: dueItems,
    dailySpendMinor: pace.dailyMinor,
  });
  // Income and bills whose day came but nobody confirmed yet (ADR-059, ADR-061).
  const awaiting = scheduled.filter((e) => e.awaitingReceipt && e.occurredOn <= today);
  const asked = new Set(awaiting.map((e) => e.id));
  const canEditEntry = (authorId: string | null) =>
    can(current.role, "transactions.edit_any") || (authorId === user.id && can(current.role, "transactions.edit_own"));
  const hasData = recent.items.length > 0;
  const hasAnything = hasData || items.length > 0 || paid.length > 0;
  const budgetWarnings = insights.budgets.filter((b) => b.budgetMinor !== null && b.level !== "ok");
  const total = accounts.filter((a) => !a.archived).reduce((sum, a) => sum + a.balanceMinor, 0);
  // December and January: invite to the year in review once the last months have data.
  const recapYear = insights.months.some((m) => m.incomeMinor > 0 || m.expenseMinor > 0)
    ? recapBannerYear(today)
    : null;

  return (
    <>
      <header className="flex flex-col">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-sm text-muted-foreground">{current.name}</span>
          <span className="-my-2 flex shrink-0 items-center gap-1">
            {engagement.streak.current > 0 ? (
              <Link href="/challenges" className="shrink-0 rounded-pill">
                <StreakChip streak={engagement.streak} />
              </Link>
            ) : null}
            {members.length > 1 || unreadNotices ? <NoticesBell unread={unreadNotices} /> : null}
            {/* The desktop sidebar has its own. */}
            <DiscreetToggle className="-mr-2 md:hidden" />
          </span>
        </span>
        <h1 className="text-[clamp(26px,8vw,40px)] leading-tight font-bold tracking-tight">
          {name ? t(GREETING[part], { name }) : t(`${GREETING[part]}NoName`)}{" "}
          <span className="wave" aria-hidden>
            {GREETING_EMOJI[part]}
          </span>
        </h1>
      </header>
      <MonthSummaryCard
        summary={summary}
        balanceMinor={total}
        forecast={hasAnything ? forecast : null}
        paceDays={pace.days}
        runway={runway}
        today={today}
        currency={current.currency}
        locale={locale}
      />
      <HomeNotices
        householdId={current.id}
        notices={newNotices}
        total={unreadNotices}
        memberIds={members.map((m) => m.userId).filter((id) => id !== user.id)}
        now={new Date().toISOString()}
      />
      <HomeReceipts
        items={awaiting}
        editable={awaiting.filter((e) => canEditEntry(e.createdBy.id)).map((e) => e.id)}
        accounts={usableAccounts(accounts, user.id)
          .filter((a) => a.type !== "credit_card" || awaiting.some((e) => e.account.id === a.id))
          .map(({ id, name }) => ({ id, name }))}
        payAccounts={usableAccounts(accounts, user.id)
          .filter((a) => a.type !== "credit_card")
          .map(({ id, name, balanceMinor }) => ({ id, name, balanceMinor }))}
        currency={current.currency}
        today={today}
      />
      {recapYear ? <RecapBanner year={recapYear} /> : null}
      <PendingList householdId={current.id} currency={current.currency} />
      <DueSoon items={dueSoon} today={today} currency={current.currency} locale={locale} />
      <HomeTabs
        tabs={tabs.open}
        editable={tabs.open
          .filter(
            (tab) =>
              can(current.role, "transactions.edit_any") ||
              (tab.createdBy === user.id && can(current.role, "transactions.edit_own")),
          )
          .map((tab) => tab.id)}
        currency={current.currency}
        today={today}
      />
      {hasAnything ? (
        <MonthBills
          // Bills already asked about in "Confirm what came due" are not listed twice.
          due={dueThisMonth.filter((b) => !(b.kind === "entry" && asked.has(b.item.id))).slice(0, DUE_HOME_ROWS)}
          later={dueLater.slice(0, LATER_HOME_ROWS)}
          paid={paid}
          payAccounts={usableAccounts(accounts, user.id)
            .filter((a) => a.type !== "credit_card")
            .map(({ id, name, balanceMinor }) => ({ id, name, balanceMinor }))}
          canPay={(authorId) =>
            can(current.role, "transactions.edit_any") ||
            (authorId === user.id && can(current.role, "transactions.edit_own"))
          }
          today={today}
          currency={current.currency}
          locale={locale}
        />
      ) : null}
      {hasAnything ? (
        <HomeChallenges
          challenges={engagement.current}
          canPlay={can(current.role, "transactions.create")}
          today={today}
          currency={current.currency}
          locale={locale}
        />
      ) : null}
      {budgetWarnings.length ? (
        <Link
          href="/budgets"
          className="flex items-center gap-3 rounded-card border border-warning/50 bg-warning/10 p-4 hover:bg-warning/15"
        >
          <span className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-warning/20 text-warning">
            <AlertTriangle className="size-5" aria-hidden />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
            <span className="font-medium">{t("budgetWarningTitle", { count: budgetWarnings.length })}</span>
            <span className="text-muted-foreground">
              {budgetWarnings.map((b) => t("budgetWarningItem", { category: b.name, percent: b.percent })).join(" · ")}
            </span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        </Link>
      ) : null}
      {!hasAnything ? (
        <EmptyState
          icon={Wallet}
          title={t("emptyTitle")}
          description={t("emptyDescription")}
          action={
            <Button asChild variant="outline">
              <Link href="/settings/security">
                <Fingerprint aria-hidden />
                {t("setupPasskey")}
              </Link>
            </Button>
          }
        />
      ) : hasData ? (
        <section className="flex flex-col gap-2" aria-labelledby="recent-heading">
          <div className="flex items-center justify-between px-1">
            <h2 id="recent-heading" className="text-base font-semibold">
              {t("recent")}
            </h2>
            <Link href="/transactions" className="text-sm font-medium text-primary">
              {t("seeAll")}
            </Link>
          </div>
          <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface shadow-xs">
            {recent.items.map((item) => (
              <TransactionRow key={item.id} item={item} currency={current.currency} />
            ))}
          </ul>
        </section>
      ) : null}
      <Link href="/insights" className="flex items-center justify-center gap-1.5 py-2 text-sm font-medium text-primary">
        <BarChart3 className="size-4" aria-hidden />
        {t("moreInsights")}
      </Link>
      <Celebrations householdId={current.id} engagement={engagement} locale={locale} />
    </>
  );
}

/** Whether a coming item takes money out, brings it in, or just moves it. */
function direction(bill: UpcomingBill | UpcomingEntry): "out" | "in" | "none" {
  const type = bill.kind === "invoice" ? "expense" : bill.kind === "rule" ? bill.type : bill.item.type;
  return type === "expense" ? "out" : type === "income" ? "in" : "none";
}
