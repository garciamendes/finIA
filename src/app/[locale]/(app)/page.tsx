import { AlertTriangle, Fingerprint, Users, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { ForecastChart } from "@/components/charts/forecast-chart";
import { MonthBars } from "@/components/charts/month-bars";
import { EmptyState } from "@/components/layout/empty-state";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { listAccounts } from "@/features/accounts/queries";
import { GoalCard } from "@/features/goals/components/goal-card";
import { getCurrentHousehold } from "@/features/households/queries";
import { CategoryBars } from "@/features/insights/components/category-bars";
import { ScoreCard } from "@/features/insights/components/score-card";
import { loadInsights } from "@/features/insights/queries";
import { mergeUpcoming, UpcomingList } from "@/features/recurring/components/upcoming-list";
import { upcomingBills } from "@/features/recurring/queries";
import { PendingList } from "@/features/transactions/components/pending-list";
import { TransactionRow } from "@/features/transactions/components/transaction-row";
import { listTransactions, listUpcomingTransactions } from "@/features/transactions/queries";
import { getMyProfile } from "@/features/profile/queries";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth/session";
import { initLocale } from "@/i18n/server";
import { addDays, todayIn } from "@/lib/dates";

/** Days ahead the "Coming up" list on the home page covers. */
const UPCOMING_HOME_DAYS = 31;
const UPCOMING_HOME_ROWS = 8;
import { currencyDigits, formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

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

  const today = todayIn(current.timezone);
  const [accounts, recent, scheduled, dueBills, insights] = await Promise.all([
    listAccounts(user.claims, current.id),
    listTransactions(user.claims, current.id, {}, null, 5),
    // Card purchases are already in the card bill below.
    listUpcomingTransactions(user.claims, current.id, 20, { excludeCards: true }),
    upcomingBills(user.claims, current.id, today, UPCOMING_HOME_DAYS),
    loadInsights(user.claims, current, today),
  ]);
  // Rule occurrences, card bills and entries already typed in with a future date.
  const until = addDays(today, UPCOMING_HOME_DAYS);
  const bills = mergeUpcoming(
    dueBills,
    scheduled.filter((e) => e.occurredOn <= until),
  );
  const budgets = insights.budgets;
  const budgeted = budgets.filter((b) => b.budgetMinor !== null);
  const activeGoals = insights.goals.filter((g) => g.status === "active" || g.status === "overdue");
  const hasData = recent.items.length > 0;
  const fmt = (minor: number) => formatMoney(minor, current.currency, locale);
  const digits = currencyDigits(current.currency);
  const tInsights = await getTranslations("insights");
  const budgetWarnings = budgets.filter((b) => b.budgetMinor !== null && b.level !== "ok");
  const total = accounts.filter((a) => !a.archived).reduce((sum, a) => sum + a.balanceMinor, 0);

  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">{name ? t("greeting", { name }) : t("greetingNoName")}</h1>
      <Link href="/accounts" className="flex flex-col gap-1 rounded-card border bg-surface p-5 hover:bg-surface-muted">
        <span className="text-sm text-muted-foreground">{t("totalBalance", { household: current.name })}</span>
        <span
          className={cn("text-[28px] leading-tight font-semibold tabular-nums", total < 0 && "text-expense")}
          data-testid="total-balance"
        >
          {formatMoney(total, current.currency, locale)}
        </span>
      </Link>
      <PendingList householdId={current.id} currency={current.currency} />
      {budgetWarnings.length ? (
        <Link
          href="/budgets"
          className="flex items-start gap-3 rounded-card border border-warning/50 bg-warning/10 p-4 hover:bg-warning/15"
        >
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
          <span className="flex flex-col gap-0.5 text-sm">
            <span className="font-medium">{t("budgetWarningTitle", { count: budgetWarnings.length })}</span>
            <span className="text-muted-foreground">
              {budgetWarnings.map((b) => t("budgetWarningItem", { category: b.name, percent: b.percent })).join(" · ")}
            </span>
          </span>
        </Link>
      ) : null}
      {hasData ? <ScoreCard score={insights.score} href="/insights" /> : null}
      {bills.length ? (
        <section className="flex flex-col gap-2" aria-labelledby="upcoming-heading">
          <div className="flex items-center justify-between px-1">
            <h2 id="upcoming-heading" className="text-sm font-medium text-muted-foreground">
              {t("upcoming")}
            </h2>
            <Link href="/recurring" className="text-sm font-medium text-primary">
              {t("seeAll")}
            </Link>
          </div>
          <UpcomingList bills={bills.slice(0, UPCOMING_HOME_ROWS)} currency={current.currency} today={today} />
        </section>
      ) : null}
      {hasData ? (
        <>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle>{t("forecastTitle")}</CardTitle>
              <Link href="/insights" className="text-sm font-medium text-primary">
                {t("seeAll")}
              </Link>
            </CardHeader>
            <CardContent className="flex flex-col gap-2">
              <p className="text-sm" data-testid="forecast-eom">
                {t("forecastEndOfMonth", { amount: fmt(insights.forecast.endOfMonth.expectedMinor) })}
              </p>
              <ForecastChart
                points={insights.forecast.points.slice(0, 4)}
                currency={current.currency}
                digits={digits}
                labels={{
                  title: t("forecastTitle"),
                  expected: tInsights("expected"),
                  range: tInsights("range"),
                  table: tInsights("showTable"),
                  date: tInsights("date"),
                }}
              />
            </CardContent>
          </Card>
          {activeGoals.length ? (
            <section className="flex flex-col gap-2" aria-labelledby="goals-heading">
              <div className="flex items-center justify-between px-1">
                <h2 id="goals-heading" className="text-sm font-medium text-muted-foreground">
                  {t("goals")}
                </h2>
                <Link href="/goals" className="text-sm font-medium text-primary">
                  {t("seeAll")}
                </Link>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                {activeGoals.slice(0, 2).map((g) => (
                  <GoalCard key={g.id} goal={g} currency={current.currency} locale={locale} />
                ))}
              </div>
            </section>
          ) : null}
          {budgeted.length ? (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle>{t("budgetsTitle")}</CardTitle>
                <Link href="/budgets" className="text-sm font-medium text-primary">
                  {t("seeAll")}
                </Link>
              </CardHeader>
              <CardContent>
                <ul className="flex flex-col gap-3">
                  {budgeted.slice(0, 4).map((b) => (
                    <li key={b.categoryId} className="flex flex-col gap-1">
                      <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="truncate">{b.name}</span>
                        <span className="shrink-0 tabular-nums">
                          {t("budgetLine", { spent: fmt(b.spentMinor), budget: fmt(b.budgetMinor ?? 0) })}
                        </span>
                      </div>
                      <div
                        className="h-1.5 overflow-hidden rounded-pill bg-surface-muted"
                        role="meter"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.min(100, b.percent)}
                        aria-label={b.name}
                      >
                        <div
                          className={cn(
                            "h-full rounded-pill",
                            b.level === "over" ? "bg-expense" : b.level === "warning" ? "bg-warning" : "bg-primary",
                          )}
                          style={{ width: `${Math.min(100, b.percent)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>{t("spendingTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <CategoryBars categories={insights.categories} currency={current.currency} locale={locale} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t("monthsTitle")}</CardTitle>
            </CardHeader>
            <CardContent>
              <MonthBars
                months={insights.months}
                currency={current.currency}
                digits={digits}
                labels={{
                  title: t("monthsTitle"),
                  income: tInsights("income"),
                  expense: tInsights("expense"),
                  table: tInsights("showTable"),
                  month: tInsights("month"),
                }}
              />
            </CardContent>
          </Card>
        </>
      ) : null}
      {recent.items.length === 0 ? (
        bills.length > 0 ? null : (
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
        )
      ) : (
        <section className="flex flex-col gap-2" aria-labelledby="recent-heading">
          <div className="flex items-center justify-between px-1">
            <h2 id="recent-heading" className="text-sm font-medium text-muted-foreground">
              {t("recent")}
            </h2>
            <Link href="/transactions" className="text-sm font-medium text-primary">
              {t("seeAll")}
            </Link>
          </div>
          <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface">
            {recent.items.map((item) => (
              <TransactionRow key={item.id} item={item} currency={current.currency} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
