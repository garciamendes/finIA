import { ArrowDownRight, ArrowUpRight, ChevronRight, Landmark, Plus } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { NetWorthChart } from "@/components/charts/net-worth-chart";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ColorIcon } from "@/components/ui/color-dot";
import { getCurrentHousehold } from "@/features/households/queries";
import { KIND_ICONS } from "@/features/wealth/kind-icon";
import { signedPercent } from "@/features/wealth/networth";
import { listInvestments, netWorthHistory, type InvestmentSummary } from "@/features/wealth/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { todayIn } from "@/lib/dates";
import { currencyDigits, formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";
import { cn } from "@/lib/utils";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "wealth" });
  return { title: t("title") };
}

export default async function WealthPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("wealth");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const today = todayIn(current.timezone);
  const [history, investments] = await Promise.all([
    netWorthHistory(user.claims, current.id, today),
    listInvestments(user.claims, current.id),
  ]);
  const now = history[history.length - 1]!;
  const previous = history.length > 1 ? history[history.length - 2]! : null;
  const change = previous ? now.netMinor - previous.netMinor : null;
  const active = investments.filter((i) => !i.archived);
  const archived = investments.filter((i) => i.archived);
  const canCreate = can(current.role, "accounts.manage_shared") || can(current.role, "accounts.create_personal");
  const fmt = (minor: number) => formatMoney(minor, current.currency, locale);
  const investedMinor = active.reduce((sum, i) => sum + i.investedMinor, 0);
  const gainMinor = active.reduce((sum, i) => sum + i.gainMinor, 0);

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        action={
          canCreate ? (
            <Button asChild size="sm">
              <Link href="/wealth/new">
                <Plus aria-hidden />
                {t("new")}
              </Link>
            </Button>
          ) : null
        }
      />

      <section
        aria-labelledby="net-worth-heading"
        className="flex flex-col gap-4 rounded-card border bg-surface p-5 shadow-xs"
        data-testid="net-worth"
      >
        <div className="flex flex-col gap-1">
          <h2 id="net-worth-heading" className="text-sm text-muted-foreground">
            {t("netWorth")}
          </h2>
          <span
            className={cn(
              "text-[34px] leading-tight font-bold tracking-tight tabular-nums",
              now.netMinor < 0 && "text-expense",
            )}
            data-testid="net-worth-total"
          >
            {fmt(now.netMinor)}
          </span>
          {change !== null ? (
            <span
              className={cn(
                "flex items-center gap-1 text-sm tabular-nums",
                change > 0 ? "text-income" : change < 0 ? "text-expense" : "text-muted-foreground",
              )}
            >
              {change > 0 ? (
                <ArrowUpRight className="size-4" aria-hidden />
              ) : change < 0 ? (
                <ArrowDownRight className="size-4" aria-hidden />
              ) : null}
              {change === 0
                ? t("noChange")
                : t(change > 0 ? "upSinceLastMonth" : "downSinceLastMonth", { amount: fmt(Math.abs(change)) })}
            </span>
          ) : null}
        </div>
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-sm">
          <dt className="flex flex-col">
            <Link href="/wallet" className="font-medium hover:underline">
              {t("accounts")}
            </Link>
            <span className="text-xs text-muted-foreground">{t("accountsHint")}</span>
          </dt>
          <dd className="text-right font-medium tabular-nums" data-testid="net-worth-accounts">
            {fmt(now.accountsMinor)}
          </dd>
          <dt className="flex flex-col">
            <span className="font-medium">{t("investments")}</span>
            <span className="text-xs text-muted-foreground">{t("investmentsHint")}</span>
          </dt>
          <dd className="text-right font-medium tabular-nums" data-testid="net-worth-investments">
            {fmt(now.investmentsMinor)}
          </dd>
          <dt className="flex flex-col">
            <span className="font-medium">{t("debts")}</span>
            <span className="text-xs text-muted-foreground">{t("debtsHint")}</span>
          </dt>
          <dd
            className={cn("text-right font-medium tabular-nums", now.debtsMinor > 0 && "text-expense")}
            data-testid="net-worth-debts"
          >
            {now.debtsMinor > 0 ? `−${fmt(now.debtsMinor)}` : fmt(0)}
          </dd>
        </dl>
      </section>

      {history.length > 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("historyTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <NetWorthChart
              points={history}
              currency={current.currency}
              digits={currencyDigits(current.currency)}
              labels={{
                title: t("historyTitle"),
                net: t("netWorth"),
                accounts: t("accounts"),
                investments: t("investments"),
                debts: t("debts"),
                table: t("showTable"),
                date: t("month"),
              }}
            />
          </CardContent>
        </Card>
      ) : null}

      <section aria-labelledby="investments-heading" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-1">
          <h2 id="investments-heading" className="text-lg font-semibold">
            {t("investmentsTitle")}
          </h2>
          {active.length ? (
            <span
              className={cn("text-sm tabular-nums", gainMinor > 0 ? "text-income" : gainMinor < 0 && "text-expense")}
            >
              {t("totalGain", { invested: fmt(investedMinor), gain: signed(gainMinor, fmt) })}
            </span>
          ) : null}
        </div>
        {active.length === 0 ? (
          <EmptyState
            icon={Landmark}
            title={t("emptyTitle")}
            description={t("emptyDescription")}
            action={
              canCreate ? (
                <Button asChild>
                  <Link href="/wealth/new">
                    <Plus aria-hidden />
                    {t("new")}
                  </Link>
                </Button>
              ) : null
            }
          />
        ) : (
          <InvestmentList investments={active} currency={current.currency} userId={user.id} />
        )}
        {archived.length ? (
          <details className="flex flex-col gap-2">
            <summary className="min-h-11 cursor-pointer px-1 py-2 text-sm font-medium text-muted-foreground">
              {t("archivedCount", { count: archived.length })}
            </summary>
            <InvestmentList investments={archived} currency={current.currency} userId={user.id} />
          </details>
        ) : null}
      </section>
    </>
  );
}

function signed(minor: number, fmt: (minor: number) => string): string {
  return `${minor > 0 ? "+" : minor < 0 ? "−" : ""}${fmt(Math.abs(minor))}`;
}

async function InvestmentList({
  investments,
  currency,
  userId,
}: {
  investments: InvestmentSummary[];
  currency: string;
  userId: string;
}) {
  const t = await getTranslations("wealth");
  const locale = await getLocale();
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  return (
    <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface">
      {investments.map((i) => (
        <li key={i.id}>
          <Link
            href={`/wealth/${i.id}`}
            className="flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-surface-muted"
            data-testid="investment-row"
          >
            <ColorIcon color={i.color} icon={KIND_ICONS[i.kind]} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="line-clamp-2 font-medium break-words">{i.name}</span>
              <span className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
                {t(`kinds.${i.kind}`)}
                {i.ownership === "personal" ? (
                  <Badge variant="outline">
                    {i.ownerUserId === userId ? t("personalMine") : t("personalOf", { name: i.ownerName ?? "?" })}
                  </Badge>
                ) : null}
              </span>
            </span>
            <span className="flex flex-col items-end">
              <span className="font-semibold whitespace-nowrap tabular-nums">{fmt(i.valueMinor)}</span>
              {i.investedMinor > 0 ? (
                <span
                  className={cn(
                    "text-xs whitespace-nowrap tabular-nums",
                    i.gainMinor > 0 ? "text-income" : i.gainMinor < 0 ? "text-expense" : "text-muted-foreground",
                  )}
                >
                  {signed(i.gainMinor, fmt)}
                  {i.gainPercent !== null ? ` (${signedPercent(i.gainPercent, locale)})` : ""}
                </span>
              ) : null}
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
