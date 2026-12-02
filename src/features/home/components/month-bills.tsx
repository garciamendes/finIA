import { CalendarClock, Check, CreditCard, Repeat } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import type * as React from "react";
import { ColorIcon } from "@/components/ui/color-dot";
import { categoryIcon } from "@/features/categories/icons";
import type { UpcomingEntry } from "@/features/recurring/components/upcoming-list";
import type { UpcomingBill } from "../../recurring/queries";
import { repeatKey } from "@/features/recurring/schedule";
import type { TransactionListItem } from "../../transactions/queries";
import { Link } from "@/i18n/navigation";
import { daysBetween, dayToDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

type Due = UpcomingBill | UpcomingEntry;

function Badge({ tone, children }: { tone: "late" | "rule" | "scheduled" | "paid"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-pill px-2 py-0.5 text-[11px] leading-4 font-semibold [&>svg]:size-3",
        tone === "late" && "bg-expense/15 text-expense",
        tone === "rule" &&
          "bg-[color-mix(in_oklab,var(--palette-violet)_16%,transparent)] text-[var(--palette-violet)]",
        tone === "scheduled" && "bg-surface-muted text-muted-foreground",
        tone === "paid" && "bg-income/15 text-income",
      )}
    >
      {children}
    </span>
  );
}

/**
 * "To pay this month": what is still due (rule occurrences, card bills,
 * scheduled entries) with what recurring rules already paid this month at
 * the end, plus a peek at the start of next month.
 */
export async function MonthBills({
  due,
  later,
  paid,
  today,
  currency,
  locale,
}: {
  due: Due[];
  later: Due[];
  paid: TransactionListItem[];
  today: string;
  currency: string;
  locale: string;
}) {
  const t = await getTranslations("home");
  const tr = await getTranslations("recurring");
  const format = await getFormatter();
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  const day = (d: string) => format.dateTime(dayToDate(d), { day: "numeric", month: "short", timeZone: "UTC" });
  const when = (d: string) => {
    const n = daysBetween(today, d);
    return n > 0 ? `${day(d)} · ${t("inDays", { count: n })}` : day(d);
  };
  const nextMonth = later[0] ? format.dateTime(dayToDate(later[0].dueOn), { month: "long", timeZone: "UTC" }) : null;

  const row = (bill: Due) => {
    const late = bill.dueOn < today || (bill.kind === "invoice" && bill.overdue);
    const status = late ? (
      <Badge tone="late">{t("late")}</Badge>
    ) : bill.dueOn === today ? (
      <Badge tone="late">{t("dueToday")}</Badge>
    ) : bill.kind === "rule" ? (
      <Badge tone="rule">
        <Repeat aria-hidden />
        {tr(`every.${repeatKey(bill)}`, { count: bill.intervalCount, day: Number(bill.startOn.slice(8, 10)) })}
      </Badge>
    ) : bill.kind === "entry" ? (
      <Badge tone="scheduled">
        <CalendarClock aria-hidden />
        {t("scheduled")}
      </Badge>
    ) : null;

    const href =
      bill.kind === "entry"
        ? `/transactions/${bill.item.id}`
        : bill.kind === "rule"
          ? `/recurring/${bill.ruleId}`
          : `/accounts/${bill.accountId}/invoices?month=${bill.month.slice(0, 7)}`;
    const category = bill.kind === "entry" ? bill.item.category : bill.kind === "rule" ? bill.category : null;
    const title =
      bill.kind === "entry"
        ? bill.item.description || bill.item.category?.name || tr("untitled")
        : bill.kind === "rule"
          ? (bill.title ?? bill.category?.name ?? tr("untitled"))
          : tr("invoiceOf", { account: bill.accountName });
    const amount = bill.kind === "entry" ? bill.item.amountMinor : bill.amountMinor;

    return (
      <li key={bill.key}>
        <Link
          href={href}
          className="flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-ring"
        >
          {bill.kind === "invoice" ? (
            <ColorIcon color={late || bill.dueOn === today ? "rose" : "slate"} icon={CreditCard} />
          ) : category ? (
            <ColorIcon color={category.color} icon={categoryIcon(category.icon)} />
          ) : (
            <ColorIcon color="violet" icon={CalendarClock} />
          )}
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate font-medium">{title}</span>
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
              {status}
              <span>{when(bill.dueOn)}</span>
            </span>
          </span>
          <span className="font-semibold whitespace-nowrap tabular-nums">{fmt(amount)}</span>
        </Link>
      </li>
    );
  };

  return (
    <section className="flex flex-col gap-2" aria-labelledby="to-pay-heading" data-testid="month-bills">
      <div className="flex items-center justify-between px-1">
        <h2 id="to-pay-heading" className="text-base font-semibold">
          {t("toPayTitle")}
        </h2>
        <Link href="/recurring" className="text-sm font-medium text-primary">
          {t("seeAll")}
        </Link>
      </div>
      <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface shadow-xs">
        {due.map(row)}
        {due.length === 0 ? (
          <li className="flex min-h-14 items-center gap-3 px-4 py-2 text-sm text-muted-foreground">
            <ColorIcon color="green" icon={Check} />
            {t("nothingToPay")}
          </li>
        ) : null}
        {paid.map((item) => (
          <li key={item.id}>
            <Link
              href={`/transactions/${item.id}`}
              className="flex min-h-16 items-center gap-3 px-4 py-2.5 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              {item.category ? (
                <ColorIcon color={item.category.color} icon={categoryIcon(item.category.icon)} />
              ) : (
                <ColorIcon color="green" icon={Check} />
              )}
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-medium">
                  {item.description || item.category?.name || tr("untitled")}
                </span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
                  <Badge tone="paid">
                    <Check aria-hidden />
                    {t("paid")}
                  </Badge>
                  <span className="truncate">{day(item.occurredOn)}</span>
                </span>
              </span>
              <span className="font-semibold whitespace-nowrap text-muted-foreground tabular-nums line-through">
                {fmt(item.amountMinor)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {later.length ? (
        <>
          <h3 className="mt-2 px-1 text-sm font-medium text-muted-foreground first-letter:uppercase">
            {t("nextMonth", { month: nextMonth ?? "" })}
          </h3>
          <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface shadow-xs">
            {later.map(row)}
          </ul>
        </>
      ) : null}
    </section>
  );
}
