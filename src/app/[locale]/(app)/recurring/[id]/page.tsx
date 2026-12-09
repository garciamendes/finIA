import { AlertTriangle } from "lucide-react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { listCategories } from "@/features/categories/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { RuleActions } from "@/features/recurring/components/rule-actions";
import { RuleForm } from "@/features/recurring/components/rule-form";
import { listRules } from "@/features/recurring/queries";
import { SignedAmount } from "@/features/transactions/components/transaction-row";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { dayToDate, todayIn } from "@/lib/dates";
import { can } from "@/lib/permissions/capabilities";
import { repeatKey } from "@/features/recurring/schedule";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "recurring" });
  return { title: t("detailTitle") };
}

export default async function RulePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const locale = await initLocale(params);
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const t = await getTranslations("recurring");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const [rule] = await listRules(user.claims, current.id, id);
  if (!rule) notFound();
  const canEdit =
    can(current.role, "transactions.edit_any") || (rule.createdBy === user.id && can(current.role, "recurring.manage"));
  const [accounts, categories] = canEdit
    ? await Promise.all([listAccounts(user.claims, current.id), listCategories(user.claims, current.id)])
    : [[], []];
  const usable = usableAccounts(accounts, user.id);
  const accountOptions = accounts
    .filter((a) => usable.includes(a) || a.id === rule.account.id || a.id === rule.toAccount?.id)
    .map(({ id: accountId, name }) => ({ id: accountId, name }));
  const fmtDay = (day: string) =>
    format.dateTime(dayToDate(day), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <>
      <PageHeader
        title={rule.description ?? rule.category?.name ?? t("untitled")}
        description={t("createdBy", { name: rule.createdByName ?? t("someone") })}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/recurring">{tc("back")}</Link>
          </Button>
        }
      />
      <div className="flex flex-col items-center gap-1 text-center">
        <SignedAmount
          type={rule.type}
          amountMinor={rule.amountMinor}
          currency={current.currency}
          className="text-[40px] leading-none"
        />
        <p className="text-sm text-muted-foreground">
          {t(`every.${repeatKey(rule)}`, { count: rule.intervalCount, day: Number(rule.startOn.slice(8, 10)) })}
          {" · "}
          {rule.paused ? t("pausedLabel") : rule.nextOn ? t("nextOn", { date: fmtDay(rule.nextOn) }) : t("ended")}
        </p>
        <p className="text-xs text-muted-foreground">
          {t("summary", { start: fmtDay(rule.startOn), count: rule.generatedCount })}
        </p>
      </div>
      {rule.lastError ? (
        <Alert variant="warning">
          <AlertTriangle aria-hidden />
          <AlertTitle>{t("errorTitle")}</AlertTitle>
          <AlertDescription>{t("errorBody")}</AlertDescription>
        </Alert>
      ) : null}
      {canEdit ? (
        <>
          <RuleActions ruleId={rule.id} paused={rule.paused} />
          <Card>
            <CardContent>
              <RuleForm
                householdId={current.id}
                rule={{
                  id: rule.id,
                  type: rule.type,
                  amountMinor: rule.amountMinor,
                  accountId: rule.account.id,
                  toAccountId: rule.toAccount?.id ?? null,
                  categoryId: rule.category?.id ?? null,
                  description: rule.description,
                  isPrivate: rule.isPrivate,
                  confirmReceipt: rule.confirmReceipt,
                  isSubscription: rule.isSubscription,
                  frequency: rule.frequency,
                  intervalCount: rule.intervalCount,
                  startOn: rule.startOn,
                  endOn: rule.endOn,
                }}
                accounts={accountOptions}
                categories={categories
                  .filter((c) => !c.archived || c.id === rule.category?.id)
                  .map(({ id: categoryId, name, parentId, kind }) => ({ id: categoryId, name, parentId, kind }))}
                currency={current.currency}
                today={todayIn(current.timezone)}
                canSetPrivate={rule.createdBy === user.id}
              />
            </CardContent>
          </Card>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">{t("readOnly")}</p>
      )}
    </>
  );
}
