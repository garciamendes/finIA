import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AiStatusNotice } from "@/features/ai/components/ai-status-notice";
import { AnomalyList } from "@/features/ai/components/anomaly-list";
import { AssistantChat } from "@/features/ai/components/assistant-chat";
import { SummaryCard } from "@/features/ai/components/summary-card";
import { UsageMeter } from "@/features/ai/components/usage-meter";
import { WhatIf } from "@/features/ai/components/what-if";
import { loadAnomalies, loadMonthFacts, summaryMonths } from "@/features/ai/data";
import { getCurrentHousehold } from "@/features/households/queries";
import { loadInsights } from "@/features/insights/queries";
import { redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { aiStatus } from "@/lib/ai/server";
import { requireUser } from "@/lib/auth/session";
import { ISO_MONTH, monthStart, todayIn } from "@/lib/dates";
import { currencyDigits, minorToInput } from "@/lib/money";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "ai" });
  return { title: t("title") };
}

export default async function AssistantPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = await initLocale(params);
  const t = await getTranslations("ai");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const today = todayIn(current.timezone);
  const months = summaryMonths(today);
  const requested = (await searchParams).month;
  const month =
    typeof requested === "string" && ISO_MONTH.test(requested) && months.includes(`${requested}-01`)
      ? `${requested}-01`
      : monthStart(today);

  const [ai, insights, anomalies, facts] = await Promise.all([
    aiStatus(user, current.id),
    loadInsights(user.claims, current, today),
    loadAnomalies(user.claims, current, today),
    loadMonthFacts(user.claims, current.id, month, today),
  ]);
  const ready = ai.status === "ready";

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <AiStatusNotice status={ai.status} />
      {ai.status !== "unconfigured" ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("chat.title")}</CardTitle>
          </CardHeader>
          <CardContent>
            <AssistantChat enabled={ready} />
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>{t("summary.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <SummaryCard facts={facts} months={months} currency={current.currency} ai={ready} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("anomalies.title")}</CardTitle>
          <CardDescription>{t("anomalies.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <AnomalyList anomalies={anomalies} currency={current.currency} ai={ready} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("whatIf.title")}</CardTitle>
          <CardDescription>{t("whatIf.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <WhatIf
            currency={current.currency}
            ai={ready}
            defaultExtra={minorToInput(100 * 10 ** currencyDigits(current.currency), current.currency, locale)}
            base={{
              today,
              monthlyIncomeMinor: insights.score.monthlyIncomeMinor,
              monthlyExpenseMinor: insights.score.monthlyExpenseMinor,
              liquidMinor: insights.liquidMinor,
              goals: insights.goals
                .filter((g) => g.status === "active")
                .map((g) => ({
                  id: g.id,
                  name: g.name,
                  remainingMinor: g.targetMinor - g.savedMinor,
                  suggestedMonthlyMinor: g.suggestedMonthlyMinor,
                })),
            }}
          />
        </CardContent>
      </Card>
      {ai.usage && ai.status !== "off" ? (
        <Card>
          <CardContent>
            <UsageMeter usage={ai.usage} />
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
