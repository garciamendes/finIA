import { CalendarClock, CreditCard } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { ColorIcon } from "@/components/ui/color-dot";
import { categoryIcon } from "@/features/categories/icons";
import { SignedAmount } from "@/features/transactions/components/transaction-row";
import { Link } from "@/i18n/navigation";
import { dayToDate } from "@/lib/dates";
import type { TransactionListItem } from "../../transactions/queries";
import type { UpcomingBill } from "../queries";

/** A scheduled entry (already saved, dated in the future) shown among the bills. */
export type UpcomingEntry = { kind: "entry"; key: string; dueOn: string; item: TransactionListItem };

/** Bills and scheduled entries in one list, soonest first. */
export function mergeUpcoming(
  bills: UpcomingBill[],
  entries: TransactionListItem[],
): Array<UpcomingBill | UpcomingEntry> {
  const all: Array<UpcomingBill | UpcomingEntry> = [
    ...bills,
    ...entries.map((item) => ({ kind: "entry" as const, key: `entry:${item.id}`, dueOn: item.occurredOn, item })),
  ];
  return all.sort((a, b) => a.dueOn.localeCompare(b.dueOn));
}

/** Upcoming rule occurrences, card invoices and scheduled entries, soonest first. */
export async function UpcomingList({
  bills,
  currency,
  today,
}: {
  bills: Array<UpcomingBill | UpcomingEntry>;
  currency: string;
  today: string;
}) {
  const t = await getTranslations("recurring");
  const format = await getFormatter();
  const day = (d: string) =>
    d === today ? t("today") : format.dateTime(dayToDate(d), { day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface">
      {bills.map((bill) =>
        bill.kind === "entry" ? (
          <li key={bill.key}>
            <Link
              href={`/transactions/${bill.item.id}`}
              className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              {bill.item.category ? (
                <ColorIcon color={bill.item.category.color} icon={categoryIcon(bill.item.category.icon)} />
              ) : (
                <ColorIcon color="slate" icon={CalendarClock} />
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">
                  {bill.item.description || bill.item.category?.name || t("untitled")}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {day(bill.dueOn)} · {bill.item.account.name}
                </span>
              </span>
              <SignedAmount type={bill.item.type} amountMinor={bill.item.amountMinor} currency={currency} />
            </Link>
          </li>
        ) : (
          <li key={bill.key}>
            <Link
              href={
                bill.kind === "rule"
                  ? `/recurring/${bill.ruleId}`
                  : `/accounts/${bill.accountId}/invoices?month=${bill.month.slice(0, 7)}`
              }
              className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-ring"
            >
              {bill.kind === "rule" ? (
                bill.category ? (
                  <ColorIcon color={bill.category.color} icon={categoryIcon(bill.category.icon)} />
                ) : (
                  <ColorIcon color="slate" icon={CalendarClock} />
                )
              ) : (
                <ColorIcon color="slate" icon={CreditCard} />
              )}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">
                  {bill.kind === "rule"
                    ? (bill.title ?? bill.category?.name ?? t("untitled"))
                    : t("invoiceOf", { account: bill.accountName })}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {bill.kind === "invoice" && bill.overdue ? (
                    <span className="font-medium text-expense">{t("overdue")} · </span>
                  ) : null}
                  {day(bill.dueOn)} · {bill.accountName}
                </span>
              </span>
              <SignedAmount
                type={bill.kind === "rule" ? bill.type : "expense"}
                amountMinor={bill.amountMinor}
                currency={currency}
              />
            </Link>
          </li>
        ),
      )}
    </ul>
  );
}
