import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { PayInvoiceForm } from "@/features/cards/components/pay-invoice-form";
import type { InvoiceStatus } from "@/features/cards/invoice";
import { cardInvoices, invoiceEntries } from "@/features/cards/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { TransactionRow } from "@/features/transactions/components/transaction-row";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { addMonths, dayToDate, ISO_MONTH, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "invoices" });
  return { title: t("title") };
}

const STATUS_VARIANT: Record<InvoiceStatus, "default" | "income" | "expense" | "warning" | "outline"> = {
  open: "default",
  closed: "warning",
  paid: "income",
  overdue: "expense",
};

export default async function InvoicesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const locale = await initLocale(params);
  const { id } = await params;
  const { month: monthParam } = await searchParams;
  const t = await getTranslations("invoices");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const accounts = await listAccounts(user.claims, current.id);
  const account = accounts.find((a) => a.id === id);
  if (!account?.creditCard) notFound();
  const today = todayIn(current.timezone);
  const data = await cardInvoices(user.claims, current.id, id, today);
  if (!data) notFound();

  const month = monthParam && ISO_MONTH.test(monthParam) ? `${monthParam}-01` : data.current;
  const invoice = data.invoices.find((i) => i.month === month);
  const entries = invoice ? await invoiceEntries(user.claims, current.id, id, month) : [];
  const fmt = (minor: number) => formatMoney(minor, current.currency, locale);
  const fmtDay = (day: string) => format.dateTime(dayToDate(day), { day: "numeric", month: "short", timeZone: "UTC" });
  const monthLabel = (m: string) => format.dateTime(dayToDate(m), { month: "long", year: "numeric", timeZone: "UTC" });
  const usedMinor = Math.max(0, -account.committedMinor);
  const payFrom = usableAccounts(accounts, user.id).filter((a) => a.type !== "credit_card");
  const canPay = can(current.role, "transactions.create");

  return (
    <>
      <PageHeader
        title={t("title")}
        description={account.name}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href={`/accounts/${id}`}>{t("cardSettings")}</Link>
          </Button>
        }
      />
      {data.limitMinor ? (
        <Card>
          <CardContent className="flex flex-col gap-2">
            <div className="flex justify-between text-sm">
              <span>{t("limitUsed", { used: fmt(usedMinor), limit: fmt(data.limitMinor) })}</span>
              <span className="font-medium tabular-nums">
                {t("available", { amount: fmt(data.limitMinor - usedMinor) })}
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded-pill bg-surface-muted"
              role="meter"
              aria-label={t("limitMeter")}
              aria-valuemin={0}
              aria-valuemax={data.limitMinor}
              aria-valuenow={Math.min(usedMinor, data.limitMinor)}
            >
              <div
                className={usedMinor > data.limitMinor ? "h-full bg-expense" : "h-full bg-primary"}
                style={{ width: `${Math.min(100, (usedMinor * 100) / data.limitMinor)}%` }}
              />
            </div>
          </CardContent>
        </Card>
      ) : null}

      <nav className="flex items-center justify-between gap-2" aria-label={t("monthNav")}>
        <Button asChild variant="ghost" size="icon">
          <Link href={`/accounts/${id}/invoices?month=${addMonths(month, -1).slice(0, 7)}`} aria-label={t("previous")}>
            <ChevronLeft aria-hidden />
          </Link>
        </Button>
        <h2 className="text-lg font-semibold first-letter:uppercase">{monthLabel(month)}</h2>
        <Button asChild variant="ghost" size="icon">
          <Link href={`/accounts/${id}/invoices?month=${addMonths(month, 1).slice(0, 7)}`} aria-label={t("next")}>
            <ChevronRight aria-hidden />
          </Link>
        </Button>
      </nav>

      {invoice ? (
        <Card data-testid="invoice-summary">
          <CardContent className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col">
                <span className="text-sm text-muted-foreground">{t("total")}</span>
                <span className="text-[28px] leading-tight font-semibold tabular-nums" data-testid="invoice-total">
                  {fmt(invoice.totalMinor)}
                </span>
              </div>
              <Badge variant={STATUS_VARIANT[invoice.status]} data-testid="invoice-status">
                {t(`status.${invoice.status}`)}
              </Badge>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-muted-foreground">{t("closesOn")}</dt>
              <dd className="text-right">{fmtDay(invoice.closesOn)}</dd>
              <dt className="text-muted-foreground">{t("dueOn")}</dt>
              <dd className="text-right">{fmtDay(invoice.dueOn)}</dd>
              <dt className="text-muted-foreground">{t("paidSoFar")}</dt>
              <dd className="text-right tabular-nums">{fmt(invoice.paymentsMinor)}</dd>
              <dt className="text-muted-foreground">{t("remaining")}</dt>
              <dd className="text-right font-medium tabular-nums" data-testid="invoice-remaining">
                {fmt(invoice.remainingMinor)}
              </dd>
            </dl>
            {invoice.hiddenCount > 0 ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Lock className="size-4" aria-hidden />
                {t("hidden", { count: invoice.hiddenCount, amount: fmt(invoice.hiddenMinor) })}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      )}

      {invoice && invoice.remainingMinor > 0 && invoice.status !== "open" && canPay ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("payTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <PayInvoiceForm
              householdId={current.id}
              cardAccountId={id}
              month={month}
              remainingMinor={invoice.remainingMinor}
              accounts={payFrom.map(({ id: accountId, name }) => ({ id: accountId, name }))}
              currency={current.currency}
              today={today}
            />
          </CardContent>
        </Card>
      ) : null}
      {invoice && invoice.remainingMinor > 0 && invoice.status === "open" && canPay ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-primary">{t("payEarly")}</summary>
          <PayInvoiceForm
            householdId={current.id}
            cardAccountId={id}
            month={month}
            remainingMinor={invoice.remainingMinor}
            accounts={payFrom.map(({ id: accountId, name }) => ({ id: accountId, name }))}
            currency={current.currency}
            today={today}
          />
        </details>
      ) : null}

      {entries.length ? (
        <section aria-labelledby="invoice-entries" className="flex flex-col gap-2">
          <h2 id="invoice-entries" className="px-1 text-sm font-medium text-muted-foreground">
            {t("entries")}
          </h2>
          <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface">
            {entries.map((item) => (
              <TransactionRow key={item.id} item={item} currency={current.currency} />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
