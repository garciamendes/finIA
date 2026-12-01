import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { MonthBars } from "@/components/charts/month-bars";
import { ForecastChart } from "@/components/charts/forecast-chart";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentHousehold } from "@/features/households/queries";
import { ActionList } from "@/features/insights/components/action-list";
import { CategoryBars } from "@/features/insights/components/category-bars";
import { ScoreBreakdown } from "@/features/insights/components/score-breakdown";
import { ScoreCard } from "@/features/insights/components/score-card";
import { loadInsights } from "@/features/insights/queries";
import { redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { dayToDate, todayIn } from "@/lib/dates";
import { currencyDigits, formatMoney } from "@/lib/money";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "insights" });
  return { title: t("title") };
}

export default async function InsightsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("insights");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const data = await loadInsights(user.claims, current, todayIn(current.timezone));
  const fmt = (minor: number) => formatMoney(minor, current.currency, locale);
  const digits = currencyDigits(current.currency);
  const day = (d: string) => format.dateTime(dayToDate(d), { dateStyle: "medium", timeZone: "UTC" });

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <ScoreCard score={data.score} />
      <Card>
        <CardHeader>
          <CardTitle>{t("actionsTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ActionList actions={data.actions} currency={current.currency} locale={locale} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("forecastTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm">{t("endOfMonth", { amount: fmt(data.forecast.endOfMonth.expectedMinor) })}</p>
          <ForecastChart
            points={data.forecast.points}
            currency={current.currency}
            digits={digits}
            labels={{
              title: t("forecastTitle"),
              expected: t("expected"),
              range: t("range"),
              table: t("showTable"),
              date: t("date"),
            }}
          />
          <div className="flex flex-col gap-1 text-xs text-muted-foreground">
            <p className="font-medium text-foreground">{t("assumptionsTitle")}</p>
            <ul className="list-disc ps-4">
              <li>{t("assumptions.balance", { amount: fmt(data.balanceMinor) })}</li>
              <li>{t("assumptions.scheduled", { count: data.scheduledCount })}</li>
              <li>
                {t("assumptions.variable", {
                  income: fmt(data.variableMonthlyIncomeMinor),
                  expense: fmt(data.variableMonthlyExpenseMinor),
                  from: day(data.window.from),
                  days: data.window.days,
                })}
              </li>
              <li>{t("assumptions.band")}</li>
              <li>{t("assumptions.excluded")}</li>
            </ul>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("breakdownTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ScoreBreakdown score={data.score} currency={current.currency} locale={locale} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("monthsTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <MonthBars
            months={data.months}
            currency={current.currency}
            digits={digits}
            labels={{
              title: t("monthsTitle"),
              income: t("income"),
              expense: t("expense"),
              table: t("showTable"),
              month: t("month"),
            }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("categoriesTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <CategoryBars categories={data.categories} currency={current.currency} locale={locale} />
        </CardContent>
      </Card>
    </>
  );
}
