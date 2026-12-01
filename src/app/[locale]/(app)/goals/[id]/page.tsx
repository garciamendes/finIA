import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listAccounts } from "@/features/accounts/queries";
import { ContributeForm } from "@/features/goals/components/contribute-form";
import { DeleteContribution, GoalActions } from "@/features/goals/components/goal-actions";
import { GoalForm } from "@/features/goals/components/goal-form";
import { goalContributionsList, listGoals } from "@/features/goals/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { dayToDate, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";
import { cn } from "@/lib/utils";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "goals" });
  return { title: t("detailTitle") };
}

export default async function GoalPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const locale = await initLocale(params);
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const t = await getTranslations("goals");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const today = todayIn(current.timezone);
  const [goal] = await listGoals(user.claims, current.id, today, id);
  if (!goal) notFound();
  const canManage = can(current.role, "goals.manage");
  const canContribute = can(current.role, "goals.contribute") && !goal.archived;
  const [contributions, accounts] = await Promise.all([
    goalContributionsList(user.claims, goal.id),
    canManage ? listAccounts(user.claims, current.id) : Promise.resolve([]),
  ]);
  const fmt = (minor: number) => formatMoney(minor, current.currency, locale);
  const fmtDay = (day: string) => format.dateTime(dayToDate(day), { dateStyle: "medium", timeZone: "UTC" });
  const remaining = Math.max(0, goal.targetMinor - goal.savedMinor);

  return (
    <>
      <PageHeader
        title={goal.name}
        description={
          goal.account
            ? t("keptIn", { account: goal.account.name })
            : goal.targetDate
              ? t("by", { date: fmtDay(goal.targetDate) })
              : t("noDate")
        }
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/goals">{tc("back")}</Link>
          </Button>
        }
      />
      <Card>
        <CardContent className="flex flex-col gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col">
              <span className="text-[40px] leading-none font-semibold tabular-nums" data-testid="goal-saved">
                {fmt(goal.savedMinor)}
              </span>
              <span className="mt-1 text-sm text-muted-foreground tabular-nums">
                {t("ofTarget", { target: fmt(goal.targetMinor), percent: goal.progress })}
              </span>
            </div>
            {goal.status !== "active" ? (
              <Badge
                variant={goal.status === "completed" ? "income" : goal.status === "overdue" ? "warning" : "outline"}
              >
                {t(`status.${goal.status}`)}
              </Badge>
            ) : null}
          </div>
          <div
            className="h-3 overflow-hidden rounded-pill bg-surface-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={goal.progress}
            aria-label={t("progressLabel", { name: goal.name })}
          >
            <div className="h-full rounded-pill bg-primary" style={{ width: `${goal.progress}%` }} />
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-muted-foreground">{t("remaining")}</dt>
            <dd className="text-right tabular-nums">{fmt(remaining)}</dd>
            {goal.targetDate ? (
              <>
                <dt className="text-muted-foreground">{t("targetDate")}</dt>
                <dd className="text-right">{fmtDay(goal.targetDate)}</dd>
              </>
            ) : null}
            {goal.suggestedMonthlyMinor ? (
              <>
                <dt className="text-muted-foreground">{t("suggested")}</dt>
                <dd className="text-right font-medium tabular-nums">{fmt(goal.suggestedMonthlyMinor)}</dd>
              </>
            ) : null}
          </dl>
        </CardContent>
      </Card>

      {canContribute ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("contributeTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ContributeForm
              householdId={current.id}
              goalId={goal.id}
              goalName={goal.name}
              savedMinor={goal.savedMinor}
              suggestedMinor={goal.suggestedMonthlyMinor}
              currency={current.currency}
              today={today}
            />
          </CardContent>
        </Card>
      ) : null}

      {goal.byMember.length > 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("byMember")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2 text-sm">
              {goal.byMember.map((m) => (
                <li key={m.userId ?? "former"} className="flex justify-between gap-3">
                  <span>{m.userId === user.id ? t("you") : (m.name ?? t("formerMember"))}</span>
                  <span className="tabular-nums">{fmt(m.savedMinor)}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("history")}</CardTitle>
        </CardHeader>
        <CardContent>
          {contributions.length ? (
            <ul className="flex flex-col divide-y">
              {contributions.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2" data-testid="contribution-row">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm">
                      {c.userId === user.id ? t("you") : (c.userName ?? t("formerMember"))}
                      {c.note ? <span className="text-muted-foreground"> · {c.note}</span> : null}
                    </span>
                    <span className="text-xs text-muted-foreground">{fmtDay(c.contributedOn)}</span>
                  </span>
                  <span className={cn("font-medium tabular-nums", c.amountMinor < 0 && "text-expense")}>
                    {c.amountMinor < 0 ? "−" : "+"}
                    {fmt(Math.abs(c.amountMinor))}
                  </span>
                  {canManage || (c.userId === user.id && canContribute) ? (
                    <DeleteContribution id={c.id} label={t("deleteContribution")} />
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("noContributions")}</p>
          )}
        </CardContent>
      </Card>

      {canManage ? (
        <>
          <GoalActions goalId={goal.id} paused={goal.paused} archived={goal.archived} />
          {goal.archived ? null : (
            <details className="rounded-card border bg-surface p-4">
              <summary className="min-h-11 cursor-pointer py-2 font-medium">{t("edit")}</summary>
              <GoalForm
                householdId={current.id}
                goal={{
                  id: goal.id,
                  name: goal.name,
                  icon: goal.icon,
                  color: goal.color,
                  targetMinor: goal.targetMinor,
                  targetDate: goal.targetDate,
                  accountId: goal.account?.id ?? null,
                }}
                accounts={accounts
                  .filter((a) => (!a.archived && a.type !== "credit_card") || a.id === goal.account?.id)
                  .map(({ id: accountId, name }) => ({ id: accountId, name }))}
                currency={current.currency}
                today={today}
              />
            </details>
          )}
        </>
      ) : null}
    </>
  );
}
