import { ArrowUpRight, ChevronDown, TrendingUp, TvMinimalPlay } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { ColorIcon } from "@/components/ui/color-dot";
import { categoryIcon } from "@/features/categories/icons";
import { getCurrentHousehold } from "@/features/households/queries";
import { HideSubscription } from "@/features/subscriptions/components/hide-subscription";
import { recentIncrease, subscriptionTotals } from "@/features/subscriptions/detect";
import { listSubscriptions, type DetectedSubscription } from "@/features/subscriptions/queries";
import { redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { dayToDate, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

/** A price rise this recent gets a badge and a line in the "got more expensive" box. */
const RECENT_INCREASE_DAYS = 60;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "subscriptions" });
  return { title: t("title") };
}

export default async function SubscriptionsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("subscriptions");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const today = todayIn(current.timezone);
  const all = await listSubscriptions(user.claims, current.id, today);
  const visible = all.filter((s) => !s.hidden);
  const active = visible.filter((s) => s.active);
  const stopped = visible.filter((s) => !s.active);
  const hidden = all.filter((s) => s.hidden);
  const totals = subscriptionTotals(active);
  const fmt = (minor: number) => formatMoney(minor, current.currency, locale);
  const increases = active
    .map((s) => ({ s, inc: recentIncrease(s, today, RECENT_INCREASE_DAYS) }))
    .filter((x) => x.inc !== null);

  const listProps = { householdId: current.id, currency: current.currency, today };

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      {visible.length === 0 ? (
        <EmptyState icon={TvMinimalPlay} title={t("emptyTitle")} description={t("emptyDescription")} />
      ) : (
        <section
          aria-labelledby="subscriptions-total-heading"
          className="flex flex-col gap-4 rounded-card border bg-surface p-5 shadow-xs"
          data-testid="subscriptions-total"
        >
          <div className="flex flex-col gap-1">
            <h2 id="subscriptions-total-heading" className="text-sm text-muted-foreground">
              {t("perMonth")}
            </h2>
            <span
              className="text-[34px] leading-tight font-bold tracking-tight tabular-nums"
              data-testid="monthly-total"
            >
              {fmt(totals.monthlyMinor)}
            </span>
            <span className="text-sm text-muted-foreground">{t("activeCount", { count: active.length })}</span>
          </div>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
            <dt className="font-medium">{t("perYear")}</dt>
            <dd className="text-right font-medium tabular-nums" data-testid="yearly-total">
              {fmt(totals.yearlyMinor)}
            </dd>
          </dl>
        </section>
      )}

      {increases.length ? (
        <section
          aria-labelledby="increases-heading"
          className="flex flex-col gap-2 rounded-card border border-expense/30 bg-expense/5 p-4"
          data-testid="subscription-increases"
        >
          <h2 id="increases-heading" className="flex items-center gap-2 font-semibold">
            <TrendingUp className="size-5 text-expense" aria-hidden />
            {t("increasesTitle")}
          </h2>
          <ul className="flex flex-col gap-1 text-sm">
            {increases.map(({ s, inc }) => (
              <li key={s.key}>
                {t("increaseLine", {
                  name: s.name,
                  from: fmt(inc!.fromMinor),
                  to: fmt(inc!.toMinor),
                  percent: inc!.percent,
                })}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            {t("increasesHint", {
              amount: fmt(increases.reduce((sum, x) => sum + (x.inc!.toMinor - x.inc!.fromMinor), 0) * 12),
            })}
          </p>
        </section>
      ) : null}

      {active.length ? (
        <section aria-labelledby="active-heading" className="flex flex-col gap-3">
          <h2 id="active-heading" className="px-1 text-lg font-semibold">
            {t("activeTitle")}
          </h2>
          <SubscriptionList subscriptions={active} {...listProps} />
        </section>
      ) : null}

      {stopped.length ? (
        <details data-testid="subscriptions-stopped">
          <summary className="min-h-11 cursor-pointer px-1 py-2 text-sm font-medium text-muted-foreground">
            {t("stoppedCount", { count: stopped.length })}
          </summary>
          <p className="px-1 pb-2 text-xs text-muted-foreground">{t("stoppedHint")}</p>
          <SubscriptionList subscriptions={stopped} {...listProps} />
        </details>
      ) : null}

      {hidden.length ? (
        <details data-testid="subscriptions-hidden">
          <summary className="min-h-11 cursor-pointer px-1 py-2 text-sm font-medium text-muted-foreground">
            {t("hiddenCount", { count: hidden.length })}
          </summary>
          <SubscriptionList subscriptions={hidden} {...listProps} />
        </details>
      ) : null}

      <p className="px-1 text-xs text-muted-foreground">{t("howItWorks")}</p>
    </>
  );
}

async function SubscriptionList({
  subscriptions,
  householdId,
  currency,
  today,
}: {
  subscriptions: DetectedSubscription[];
  householdId: string;
  currency: string;
  today: string;
}) {
  const t = await getTranslations("subscriptions");
  const locale = await getLocale();
  const format = await getFormatter();
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  const day = (d: string, withYear = false) =>
    format.dateTime(dayToDate(d), {
      day: "numeric",
      month: "short",
      ...(withYear ? { year: "numeric" } : {}),
      timeZone: "UTC",
    });

  return (
    <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface">
      {subscriptions.map((s) => {
        const inc = recentIncrease(s, today, RECENT_INCREASE_DAYS);
        return (
          <li key={s.key} data-testid="subscription-row" data-key={s.key}>
            <details className="group">
              <summary className="flex min-h-16 cursor-pointer list-none items-center gap-3 px-4 py-2 hover:bg-surface-muted [&::-webkit-details-marker]:hidden">
                {s.meta.category ? (
                  <ColorIcon color={s.meta.category.color} icon={categoryIcon(s.meta.category.icon)} />
                ) : (
                  <ColorIcon color="slate" icon={TvMinimalPlay} />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex flex-wrap items-center gap-x-1.5">
                    <span className="line-clamp-2 font-medium break-words">{s.name}</span>
                    {inc ? (
                      <Badge variant="expense" className="gap-0.5 px-1.5 tabular-nums">
                        <ArrowUpRight className="size-3.5" aria-hidden />
                        {t("risePercent", { percent: inc.percent })}
                      </Badge>
                    ) : null}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {s.active
                      ? t("everyDay", { day: Number(s.lastChargedOn.slice(8, 10)), account: s.meta.accountName })
                      : t("lastCharge", { date: day(s.lastChargedOn, true), account: s.meta.accountName })}
                  </span>
                </span>
                <span className="flex flex-col items-end">
                  <span className="font-semibold whitespace-nowrap tabular-nums">{fmt(s.amountMinor)}</span>
                  <span className="text-xs whitespace-nowrap text-muted-foreground">{t("perMonthShort")}</span>
                </span>
                <ChevronDown
                  className="size-5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                  aria-hidden
                />
              </summary>
              <div className="flex flex-col gap-3 border-t bg-surface-muted/40 px-4 py-3">
                <p className="text-sm text-muted-foreground">
                  {s.active ? `${t("nextCharge", { date: day(s.nextChargeOn) })} · ` : null}
                  {t("since", { date: day(s.firstChargedOn, true), count: s.chargeCount })}
                  {" · "}
                  {t("perYearOf", { amount: fmt(s.amountMinor * 12) })}
                </p>
                <ol className="flex flex-col gap-1 text-sm" aria-label={t("historyLabel")}>
                  {s.history.map((h, i) => {
                    const older = s.history[i + 1];
                    const rose = older && h.amountMinor > older.amountMinor;
                    return (
                      <li key={h.on} className="flex items-center justify-between gap-3">
                        <span className="text-muted-foreground">{day(h.on, true)}</span>
                        <span
                          className={cn("flex items-center gap-1 tabular-nums", rose && "font-medium text-expense")}
                        >
                          {rose ? <ArrowUpRight className="size-3.5" aria-label={t("rose")} /> : null}
                          {fmt(h.amountMinor)}
                        </span>
                      </li>
                    );
                  })}
                </ol>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">{s.hidden ? t("hiddenHint") : t("hideHint")}</span>
                  <HideSubscription householdId={householdId} subscriptionKey={s.key} name={s.name} hidden={s.hidden} />
                </div>
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
