import { ArrowRight, Check } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { memberOptions } from "@/features/households/members";
import { getCurrentHousehold } from "@/features/households/queries";
import { RegisterDebt } from "@/features/splits/components/register-debt";
import { AttachReceipt, MarkDebtPaid, ReceiptLink } from "@/features/splits/components/settlement-receipt";
import { DeleteSettlement, SettleUp } from "@/features/splits/components/settle-up";
import { splitOverview } from "@/features/splits/queries";
import { redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { dayToDate, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";
import { cn } from "@/lib/utils";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "splits" });
  return { title: t("title") };
}

export default async function SplitsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("splits");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const [overview, members] = await Promise.all([
    splitOverview(user.claims, current.id),
    memberOptions(user, current.id),
  ]);
  const today = todayIn(current.timezone);
  const name = (id: string) =>
    id === user.id ? t("you") : (members.find((m) => m.id === id)?.name ?? t("formerMember"));
  const fmt = (minor: number) => formatMoney(minor, current.currency, locale);
  const isOwner = current.role === "owner";
  // "You owe Ana", "Ana owes you", "Ana owes Bruno" (same for payments and registered debts).
  const sentence = (kind: "owes" | "paid" | "lent", from: string, to: string, amount: number) => {
    const values = { from: name(from), to: name(to), amount: fmt(amount) };
    const keys = {
      owes: ["youOwe", "owesYou", "owes"],
      paid: ["youPaid", "paidYou", "paid"],
      lent: ["youNowOwe", "nowOwesYou", "nowOwes"],
    } as const;
    const [mine, theirs, others] = keys[kind];
    return t(from === user.id ? mine : to === user.id ? theirs : others, values);
  };
  const canSettle = can(current.role, "settlements.record");

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        action={
          canSettle ? (
            <RegisterDebt
              householdId={current.id}
              userId={user.id}
              members={members}
              currency={current.currency}
              today={today}
            />
          ) : null
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>{t("whoOwes")}</CardTitle>
        </CardHeader>
        <CardContent>
          {overview.debts.length ? (
            <ul className="flex flex-col gap-3">
              {overview.debts.map((d) => {
                const label = sentence("owes", d.fromUserId, d.toUserId, d.amountMinor);
                return (
                  <li key={`${d.fromUserId}:${d.toUserId}`} className="flex flex-wrap items-center gap-3">
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="flex min-w-0 items-center gap-2" aria-hidden>
                        <span className="truncate font-medium">{name(d.fromUserId)}</span>
                        <ArrowRight className="size-4 shrink-0 text-muted-foreground" />
                        <span className="truncate font-medium">{name(d.toUserId)}</span>
                      </span>
                      <span className="text-lg font-semibold tabular-nums" aria-hidden>
                        {fmt(d.amountMinor)}
                      </span>
                      <span className="sr-only">{label}</span>
                    </span>
                    {canSettle && (isOwner || d.fromUserId === user.id || d.toUserId === user.id) ? (
                      <SettleUp
                        householdId={current.id}
                        fromUserId={d.fromUserId}
                        toUserId={d.toUserId}
                        amountMinor={d.amountMinor}
                        currency={current.currency}
                        today={today}
                        label={t("settleUpLabel", { from: name(d.fromUserId), to: name(d.toUserId) })}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("allSettled")}</p>
          )}
        </CardContent>
      </Card>
      {overview.balances.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("balances")}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-2 text-sm">
              {overview.balances.map((b) => (
                <li key={b.userId} className="flex justify-between gap-3">
                  <span>{name(b.userId)}</span>
                  <span
                    className={cn(
                      "tabular-nums",
                      b.netMinor > 0 ? "text-income" : b.netMinor < 0 ? "text-expense" : "text-muted-foreground",
                    )}
                  >
                    {b.netMinor > 0
                      ? t("isOwed", { amount: fmt(b.netMinor) })
                      : b.netMinor < 0
                        ? t("owesTotal", { amount: fmt(-b.netMinor) })
                        : t("even")}
                  </span>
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
          {overview.settlements.length ? (
            <ul className="flex flex-col divide-y">
              {overview.settlements.map((s) => {
                const canManage = canSettle && (isOwner || [s.fromUserId, s.toUserId, s.createdBy].includes(user.id));
                const day = (d: string) => format.dateTime(dayToDate(d), { dateStyle: "medium", timeZone: "UTC" });
                return (
                  <li key={s.id} className="flex items-start gap-3 py-3" data-testid="settlement-row">
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-sm">
                        {sentence(s.kind === "debt" ? "lent" : "paid", s.fromUserId, s.toUserId, s.amountMinor)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {day(s.settledOn)}
                        {s.note ? ` · ${s.note}` : ""}
                      </span>
                      {s.kind === "debt" ? (
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
                          {s.paidOn ? (
                            <Badge variant="income">
                              <Check className="size-3.5" aria-hidden />
                              {t("paidOn", { date: day(s.paidOn) })}
                            </Badge>
                          ) : canManage ? (
                            <MarkDebtPaid
                              householdId={current.id}
                              debt={s}
                              today={today}
                              sentence={sentence("paid", s.fromUserId, s.toUserId, s.amountMinor)}
                            />
                          ) : (
                            <Badge variant="outline">{t("unpaid")}</Badge>
                          )}
                          {s.paidOn && s.paidBy?.hasReceipt ? (
                            <ReceiptLink settlementId={s.paidBy.settlementId} />
                          ) : null}
                        </span>
                      ) : s.receipt ? (
                        <span>
                          <ReceiptLink settlementId={s.id} />
                        </span>
                      ) : canManage ? (
                        <span>
                          <AttachReceipt settlementId={s.id} />
                        </span>
                      ) : null}
                    </span>
                    {isOwner || s.createdBy === user.id ? (
                      <DeleteSettlement id={s.id} label={t(s.kind === "debt" ? "deleteDebt" : "deleteSettlement")} />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("noSettlements")}</p>
          )}
        </CardContent>
      </Card>
    </>
  );
}
