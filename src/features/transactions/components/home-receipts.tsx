"use client";

import { HandCoins } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { dayToDate, daysBetween } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { TransactionListItem } from "../queries";
import type { PayAccount } from "../paid";
import { snoozeKey, type ReceiptAccount } from "../receipt";
import { MarkPaidButton } from "./payment-status";
import { ConfirmReceiptButton } from "./receipt-status";

const SNOOZE_EVENT = "bm-receipt-snooze";

function subscribe(onChange: () => void) {
  window.addEventListener(SNOOZE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(SNOOZE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/**
 * "Did you receive it?" / "Did you pay it?" on the home page (ADR-059,
 * ADR-061): income and bills whose day has come and that nobody confirmed
 * yet. "Not yet" hides a row on this device until tomorrow; the entry keeps
 * waiting (and out of the balance) until answered.
 */
export function HomeReceipts({
  items,
  editable,
  accounts,
  payAccounts,
  currency,
  today,
}: {
  items: TransactionListItem[];
  /** Ids of the entries the reader may confirm. */
  editable: string[];
  accounts: ReceiptAccount[];
  /** Accounts a bill can be paid from (no cards), with today's balance. */
  payAccounts: PayAccount[];
  currency: string;
  today: string;
}) {
  const t = useTranslations("home");
  const tt = useTranslations("transactions");
  const locale = useLocale();
  const format = useFormatter();
  const snoozed = useSyncExternalStore(
    subscribe,
    () =>
      items
        .filter((i) => readFlag(snoozeKey(i.id, today)))
        .map((i) => i.id)
        .join(","),
    () => "",
  ).split(",");

  const visible = items.filter((i) => !snoozed.includes(i.id));
  const onlyIncome = visible.every((i) => i.type === "income");
  if (visible.length === 0) return null;

  const when = (day: string, income: boolean) => {
    const late = daysBetween(day, today);
    if (late <= 0) return t(income ? "receiptsToday" : "paymentToday");
    if (late === 1) return t(income ? "receiptsYesterday" : "paymentYesterday");
    return t(income ? "receiptsSince" : "paymentSince", {
      date: format.dateTime(dayToDate(day), { day: "numeric", month: "short", timeZone: "UTC" }),
    });
  };

  return (
    <section
      className="flex flex-col gap-3 rounded-card border border-warning/50 bg-warning/10 p-4"
      aria-labelledby="receipts-heading"
      data-testid="home-receipts"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-warning/20">
          <HandCoins className="size-5" aria-hidden />
        </span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <h2 id="receipts-heading" className="font-semibold">
            {onlyIncome ? t("receiptsTitle", { count: visible.length }) : t("confirmTitle")}
          </h2>
          <span className="text-sm text-muted-foreground">
            {onlyIncome ? t("receiptsHint", { count: visible.length }) : t("confirmHint")}
          </span>
        </span>
      </div>
      <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface">
        {visible.map((item) => {
          const name = item.description || item.category?.name || tt("uncategorized");
          const income = item.type === "income";
          return (
            <li key={item.id} className="flex flex-col gap-2 px-4 py-3" data-testid="receipt-row">
              <Link href={`/transactions/${item.id}`} className="flex items-center gap-3">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{name}</span>
                  <span className="truncate text-sm text-muted-foreground">
                    {when(item.occurredOn, income)} · {item.account.name}
                  </span>
                </span>
                <span
                  className={cn(
                    "font-semibold whitespace-nowrap tabular-nums",
                    income ? "text-income" : "text-expense",
                  )}
                >
                  {income ? "+" : "−"}
                  {formatMoney(item.amountMinor, currency, locale)}
                </span>
              </Link>
              {editable.includes(item.id) ? (
                <span className="flex gap-2">
                  {income ? (
                    <ConfirmReceiptButton
                      entry={{ ...item, accountId: item.account.id, label: name }}
                      accounts={accounts}
                      currency={currency}
                      today={today}
                      short
                      className="flex-1"
                    />
                  ) : (
                    <MarkPaidButton
                      entry={{ ...item, accountId: item.account.id, label: name }}
                      accounts={payAccounts}
                      currency={currency}
                      today={today}
                      short
                      className="flex-1"
                    />
                  )}
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => {
                      try {
                        window.localStorage.setItem(snoozeKey(item.id, today), "1");
                      } catch {
                        // Private mode: the row just stays.
                      }
                      window.dispatchEvent(new Event(SNOOZE_EVENT));
                    }}
                  >
                    {t("receiptsLater")}
                  </Button>
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
