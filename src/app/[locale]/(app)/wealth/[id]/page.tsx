import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentHousehold } from "@/features/households/queries";
import { EntryForm } from "@/features/wealth/components/entry-form";
import { DeleteEntry, InvestmentActions } from "@/features/wealth/components/investment-actions";
import { InvestmentForm } from "@/features/wealth/components/investment-form";
import { signedPercent } from "@/features/wealth/networth";
import { listInvestments } from "@/features/wealth/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { dayToDate, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";
import { cn } from "@/lib/utils";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "wealth" });
  return { title: t("detailTitle") };
}

export default async function InvestmentPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const locale = await initLocale(params);
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const t = await getTranslations("wealth");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const [investment] = await listInvestments(user.claims, current.id, id);
  if (!investment) notFound();
  const today = todayIn(current.timezone);
  const canManage =
    investment.ownership === "shared"
      ? can(current.role, "accounts.manage_shared")
      : investment.ownerUserId === user.id && can(current.role, "accounts.create_personal");
  const fmt = (minor: number) => formatMoney(minor, current.currency, locale);
  const fmtDay = (day: string) => format.dateTime(dayToDate(day), { dateStyle: "medium", timeZone: "UTC" });
  const gainClass =
    investment.gainMinor > 0 ? "text-income" : investment.gainMinor < 0 ? "text-expense" : "text-muted-foreground";
  const owner =
    investment.ownership === "shared"
      ? t("sharedOwnership")
      : investment.ownerUserId === user.id
        ? t("personalMine")
        : t("personalOf", { name: investment.ownerName ?? "?" });

  return (
    <>
      <PageHeader
        title={investment.name}
        description={`${t(`kinds.${investment.kind}`)} · ${owner}`}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/wealth">{tc("back")}</Link>
          </Button>
        }
      />
      <Card>
        <CardContent className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col">
              <span className="text-[40px] leading-none font-semibold tabular-nums" data-testid="investment-value">
                {fmt(investment.valueMinor)}
              </span>
              {investment.lastUpdatedOn ? (
                <span className="mt-1 text-sm text-muted-foreground">
                  {t("updatedOn", { date: fmtDay(investment.lastUpdatedOn) })}
                </span>
              ) : null}
            </div>
            {investment.archived ? <Badge variant="outline">{t("archivedBadge")}</Badge> : null}
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-muted-foreground">{t("invested")}</dt>
            <dd className="text-right tabular-nums">{fmt(investment.investedMinor)}</dd>
            <dt className="text-muted-foreground">{t("gain")}</dt>
            <dd className={cn("text-right font-medium tabular-nums", gainClass)} data-testid="investment-gain">
              {investment.gainMinor > 0 ? "+" : investment.gainMinor < 0 ? "−" : ""}
              {fmt(Math.abs(investment.gainMinor))}
              {investment.gainPercent !== null ? ` (${signedPercent(investment.gainPercent, locale)})` : ""}
            </dd>
          </dl>
        </CardContent>
      </Card>

      {canManage && !investment.archived ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("updateTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <EntryForm
              householdId={current.id}
              investmentId={investment.id}
              lastValueMinor={investment.valueMinor}
              currency={current.currency}
              today={today}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("history")}</CardTitle>
        </CardHeader>
        <CardContent>
          {investment.entries.length ? (
            <ul className="flex flex-col divide-y">
              {investment.entries.map((e) => (
                <li key={e.id} className="flex items-center gap-3 py-2" data-testid="investment-entry">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-medium tabular-nums">{fmt(e.valueMinor)}</span>
                    <span className="text-xs text-muted-foreground">
                      {fmtDay(e.enteredOn)}
                      {e.note ? ` · ${e.note}` : ""}
                    </span>
                  </span>
                  {e.contributedMinor !== 0 ? (
                    <span
                      className={cn(
                        "text-sm whitespace-nowrap tabular-nums",
                        e.contributedMinor > 0 ? "text-income" : "text-expense",
                      )}
                    >
                      {e.contributedMinor > 0
                        ? t("depositShort", { amount: fmt(e.contributedMinor) })
                        : t("withdrawalShort", { amount: fmt(-e.contributedMinor) })}
                    </span>
                  ) : null}
                  {canManage && investment.entries.length > 1 ? (
                    <DeleteEntry id={e.id} label={t("deleteEntry")} />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("noEntries")}</p>
          )}
        </CardContent>
      </Card>

      {canManage ? (
        <>
          <InvestmentActions id={investment.id} archived={investment.archived} />
          {investment.archived ? null : (
            <details className="rounded-card border bg-surface p-4">
              <summary className="min-h-11 cursor-pointer py-2 font-medium">{t("edit")}</summary>
              <InvestmentForm
                householdId={current.id}
                currency={current.currency}
                today={today}
                ownershipOptions={[investment.ownership]}
                investment={{
                  id: investment.id,
                  name: investment.name,
                  kind: investment.kind,
                  color: investment.color,
                }}
              />
            </details>
          )}
        </>
      ) : null}
    </>
  );
}
