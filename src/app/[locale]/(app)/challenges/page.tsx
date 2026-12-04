import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { suggestCategory } from "@/features/engagement/challenges";
import { AchievementGrid } from "@/features/engagement/components/achievement-grid";
import { Celebrations } from "@/features/engagement/components/celebrations";
import { ChallengeCard } from "@/features/engagement/components/challenge-card";
import { NewChallenge } from "@/features/engagement/components/new-challenge";
import { StreakCard } from "@/features/engagement/components/streak-card";
import { loadEngagement } from "@/features/engagement/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { addMonths, daysBetween, dayToDate, monthEnd, monthStart, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "engagement" });
  return { title: t("title") };
}

export default async function ChallengesPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("engagement");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const today = todayIn(current.timezone);
  const data = await loadEngagement(user.claims, current, today);
  const canPlay = can(current.role, "transactions.create");
  const monthName = (day: string) => format.dateTime(dayToDate(day), { month: "long", timeZone: "UTC" });
  const unlocked = data.achievements.filter((a) => a.unlocked).length;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <StreakCard streak={data.streak} week={data.week} />

      <section className="flex flex-col gap-3" aria-labelledby="challenges-heading">
        <div className="flex items-center justify-between gap-2 px-1">
          <h2 id="challenges-heading" className="text-base font-semibold first-letter:uppercase">
            {t("monthChallenges", { month: monthName(today) })}
          </h2>
          {canPlay ? (
            <NewChallenge
              householdId={current.id}
              running={data.current.map((c) => c.kind)}
              categories={data.categories}
              suggestedCategoryId={suggestCategory(data.categories)?.id ?? null}
              daysLeft={daysBetween(today, monthEnd(today)) + 1}
              previousMonth={monthName(addMonths(monthStart(today), -1))}
              previousSpent={
                data.previousMonthSpentMinor > 0
                  ? formatMoney(data.previousMonthSpentMinor, current.currency, locale)
                  : null
              }
            />
          ) : null}
        </div>
        {data.current.length ? (
          <ul className="flex flex-col gap-2">
            {data.current.map((c) => (
              <li key={c.id}>
                <ChallengeCard
                  challenge={c}
                  today={today}
                  currency={current.currency}
                  locale={locale}
                  canDrop={canPlay}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-card border border-dashed p-4 text-sm text-muted-foreground">
            {canPlay ? t("noChallenges") : t("noChallengesViewer")}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="achievements-heading">
        <div className="flex items-baseline justify-between gap-2 px-1">
          <h2 id="achievements-heading" className="text-base font-semibold">
            {t("achievementsTitle")}
          </h2>
          <span className="text-sm text-muted-foreground">
            {t("achievementsCount", { count: unlocked, total: data.achievements.length })}
          </span>
        </div>
        <AchievementGrid items={data.achievements} />
      </section>

      {data.past.length ? (
        <section className="flex flex-col gap-3" aria-labelledby="past-heading">
          <h2 id="past-heading" className="px-1 text-base font-semibold">
            {t("pastTitle")}
          </h2>
          <ul className="flex flex-col divide-y rounded-card border bg-surface px-4">
            {data.past.map((c) => (
              <li key={c.id} className="flex flex-col gap-1 py-3">
                <span className="text-xs text-muted-foreground first-letter:uppercase">
                  {format.dateTime(dayToDate(c.month), { month: "long", year: "numeric", timeZone: "UTC" })}
                </span>
                <ChallengeCard challenge={c} today={today} currency={current.currency} locale={locale} compact />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Celebrations householdId={current.id} engagement={data} locale={locale} />
    </>
  );
}
