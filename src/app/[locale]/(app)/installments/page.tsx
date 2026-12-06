import { CalendarCheck, ChevronRight, CreditCard, PartyPopper } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ColorIcon } from "@/components/ui/color-dot";
import { categoryIcon } from "@/features/categories/icons";
import { getCurrentHousehold } from "@/features/households/queries";
import { installmentsOverview, type PlanProgress } from "@/features/installments/progress";
import { listInstallments } from "@/features/installments/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { addMonths, dayToDate, monthStart, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "installments" });
  return { title: t("title") };
}

/** Finished plans stay listed for this many months after their last installment. */
const FINISHED_MONTHS = 6;

export default async function InstallmentsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("installments");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });

  const today = todayIn(current.timezone);
  const overview = installmentsOverview(await listInstallments(user.claims, current.id), today);
  const fmt = (minor: number) => formatMoney(minor, current.currency, locale);
  const sameYear = (day: string) => day.slice(0, 4) === today.slice(0, 4);
  const dayLabel = (day: string) =>
    format.dateTime(dayToDate(day), {
      day: "numeric",
      month: "short",
      ...(sameYear(day) ? {} : { year: "numeric" }),
      timeZone: "UTC",
    });
  const monthLabel = (day: string, style: "short" | "long" = "short") =>
    format.dateTime(dayToDate(day), {
      month: style,
      ...(sameYear(day) ? {} : { year: "numeric" }),
      timeZone: "UTC",
    });
  // Compact month for the bars: "dez.", then "jan. 27" once the year changes.
  const barLabel = (day: string) =>
    sameYear(day)
      ? monthLabel(day)
      : `${format.dateTime(dayToDate(day), { month: "short", timeZone: "UTC" })} ${day.slice(2, 4)}`;
  const cutoff = addMonths(monthStart(today), -FINISHED_MONTHS);
  const finished = overview.finished.filter((p) => p.endsOn >= cutoff);

  if (overview.active.length === 0 && finished.length === 0) {
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} />
        <EmptyState icon={CreditCard} title={t("emptyTitle")} description={t("emptyDescription")} />
      </>
    );
  }

  const peak = Math.max(1, ...overview.months.map((m) => m.amountMinor));
  const lastMonth = overview.months.at(-1);

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <section
        aria-labelledby="installments-total-heading"
        className="flex flex-col gap-4 rounded-card border bg-surface p-5 shadow-xs"
        data-testid="installments-summary"
      >
        {overview.active.length ? (
          <>
            <div className="flex flex-col gap-1">
              <h2 id="installments-total-heading" className="text-sm text-muted-foreground">
                {t("remainingTitle")}
              </h2>
              <span
                className="text-[34px] leading-tight font-bold tracking-tight tabular-nums"
                data-testid="installments-remaining"
              >
                {fmt(overview.remainingMinor)}
              </span>
              <p className="text-sm text-muted-foreground">
                {t("activeCount", { count: overview.active.length })}
                {lastMonth ? ` · ${t("allDone", { month: monthLabel(lastMonth.month, "long") })}` : null}
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-0.5 rounded-xl bg-surface-muted p-3">
                <dt className="text-xs text-muted-foreground">{t("thisMonth")}</dt>
                <dd className="font-semibold tabular-nums" data-testid="installments-this-month">
                  {fmt(overview.thisMonthMinor)}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5 rounded-xl bg-surface-muted p-3">
                <dt className="text-xs text-muted-foreground">{t("nextMonth")}</dt>
                <dd className="font-semibold tabular-nums">{fmt(overview.months[1]?.amountMinor ?? 0)}</dd>
              </div>
            </dl>
          </>
        ) : (
          <p id="installments-total-heading" className="flex items-center gap-2 font-medium">
            <PartyPopper className="size-5 text-income" aria-hidden />
            {t("nothingLeft")}
          </p>
        )}
      </section>

      {overview.months.length > 1 ? (
        <Card data-testid="installments-months">
          <CardHeader>
            <CardTitle>{t("monthsTitle")}</CardTitle>
            <p className="text-sm text-muted-foreground">{t("monthsHelp")}</p>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-3">
              {overview.months.map((m) => (
                <li key={m.month} className="flex flex-col gap-1" data-testid="installments-month">
                  <div className="flex items-center gap-3 text-sm">
                    <span className="w-16 shrink-0 whitespace-nowrap text-muted-foreground first-letter:uppercase">
                      {barLabel(m.month)}
                    </span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-pill bg-surface-muted" aria-hidden>
                      <div
                        className="h-full rounded-pill bg-primary"
                        style={{ width: `${Math.max(m.amountMinor ? 2 : 0, (m.amountMinor * 100) / peak)}%` }}
                      />
                    </div>
                    <span className="w-24 shrink-0 text-right font-medium tabular-nums">{fmt(m.amountMinor)}</span>
                  </div>
                  {m.ending.length ? (
                    <p className="pl-19 text-xs text-income">
                      {t("ending", {
                        names: m.ending.map((e) => e.name || t("untitled")).join(", "),
                        count: m.ending.length,
                      })}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      {overview.active.length ? (
        <section aria-labelledby="installments-active-heading" className="flex flex-col gap-3">
          <h2 id="installments-active-heading" className="text-lg font-semibold">
            {t("activeTitle")}
          </h2>
          <ul className="flex flex-col gap-3">
            {overview.active.map((p) => (
              <PlanCard
                key={p.planId}
                plan={p}
                fmt={fmt}
                lines={{
                  title: p.description || p.category?.name || t("untitled"),
                  progress: t("progress", { paid: p.paidCount, count: p.count }),
                  perMonth: t("perMonth", { amount: fmt(p.installmentMinor), count: p.count }),
                  remaining: t("left", { count: p.remainingCount }),
                  next: p.next
                    ? t(p.next.dueOn === today ? "nextToday" : "next", {
                        number: p.next.number,
                        date: dayLabel(p.next.dueOn),
                      })
                    : "",
                  ends: t("ends", { month: monthLabel(p.endsOn, "long") }),
                  meter: t("meter", { paid: p.paidCount, count: p.count }),
                }}
              />
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{t("paidHelp")}</p>
        </section>
      ) : null}

      {finished.length ? (
        <details className="group rounded-card border bg-surface" data-testid="installments-finished">
          <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-4 font-medium">
            <CalendarCheck className="size-5 text-income" aria-hidden />
            <span className="flex-1">{t("finishedTitle", { count: finished.length })}</span>
            <ChevronRight
              className="size-5 text-muted-foreground transition-transform group-open:rotate-90"
              aria-hidden
            />
          </summary>
          <ul className="flex flex-col divide-y border-t">
            {finished.map((p) => (
              <li key={p.planId}>
                <Link
                  href={`/transactions/${p.firstTransactionId}`}
                  className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-surface-muted"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{p.description || p.category?.name || t("untitled")}</span>
                    <span className="text-xs text-muted-foreground">
                      {t("finishedOn", { count: p.count, month: monthLabel(p.endsOn, "long") })}
                    </span>
                  </span>
                  <span className="font-medium whitespace-nowrap tabular-nums">{fmt(p.totalMinor)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function PlanCard({
  plan,
  fmt,
  lines,
}: {
  plan: PlanProgress;
  fmt: (minor: number) => string;
  lines: Record<"title" | "progress" | "perMonth" | "remaining" | "next" | "ends" | "meter", string>;
}) {
  const percent = Math.round((plan.paidCount * 100) / plan.count);
  return (
    <li data-testid="installment-plan" data-plan={plan.planId}>
      <Link
        href={`/transactions/${plan.next?.transactionId ?? plan.firstTransactionId}`}
        className="flex flex-col gap-3 rounded-card border bg-surface p-4 shadow-xs hover:bg-surface-muted"
      >
        <div className="flex items-start gap-3">
          <ColorIcon
            color={plan.category?.color ?? "slate"}
            icon={plan.category ? categoryIcon(plan.category.icon) : CreditCard}
          />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-semibold">{lines.title}</span>
            <span className="truncate text-xs text-muted-foreground">
              {plan.account.name} · {lines.perMonth}
            </span>
          </span>
          <span className="flex flex-col items-end">
            <span className="font-semibold whitespace-nowrap tabular-nums" data-testid="plan-remaining">
              {fmt(plan.remainingMinor)}
            </span>
            <span className="text-xs whitespace-nowrap text-muted-foreground">{lines.remaining}</span>
          </span>
        </div>
        <div className="flex flex-col gap-1.5">
          <div
            className="h-2 overflow-hidden rounded-pill bg-surface-muted"
            role="meter"
            aria-label={lines.meter}
            aria-valuemin={0}
            aria-valuemax={plan.count}
            aria-valuenow={plan.paidCount}
          >
            <div className="h-full rounded-pill bg-income" style={{ width: `${percent}%` }} />
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground tabular-nums" data-testid="plan-progress">
              {lines.progress}
            </span>
            <span>{lines.ends}</span>
          </div>
          {lines.next ? <span className="text-xs text-muted-foreground">{lines.next}</span> : null}
        </div>
      </Link>
    </li>
  );
}
