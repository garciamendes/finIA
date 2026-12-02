"use client";

import { Loader2 } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { dayToDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { loadTransactions } from "../actions";
import type { TransactionListItem, TransactionPage } from "../queries";
import type { TransactionFilters } from "../schemas";
import { TransactionRow } from "./transaction-row";

export function groupByDay(items: TransactionListItem[]) {
  const groups: Array<{ day: string; items: TransactionListItem[]; net: number }> = [];
  for (const item of items) {
    let group = groups[groups.length - 1];
    if (!group || group.day !== item.occurredOn) {
      group = { day: item.occurredOn, items: [], net: 0 };
      groups.push(group);
    }
    group.items.push(item);
    group.net += item.type === "income" ? item.amountMinor : item.type === "expense" ? -item.amountMinor : 0;
  }
  return groups;
}

/** Transactions grouped by day, loading more as the end of the list scrolls into view. */
export function TransactionList({
  householdId,
  currency,
  filters,
  initial,
}: {
  householdId: string;
  currency: string;
  filters: TransactionFilters;
  initial: TransactionPage;
}) {
  const t = useTranslations("transactions");
  const format = useFormatter();
  const thisYear = format.dateTime(new Date(), { year: "numeric", timeZone: "UTC" });
  const locale = useLocale();
  const errorMessage = useActionErrorMessage();
  const [items, setItems] = useState(initial.items);
  const [cursor, setCursor] = useState(initial.nextCursor);
  const [pending, startTransition] = useTransition();
  const sentinel = useRef<HTMLDivElement>(null);

  // Server refreshes (after an edit/undo) replace the first page.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setItems(initial.items);
    setCursor(initial.nextCursor);
  }

  function loadMore() {
    if (!cursor || pending) return;
    startTransition(async () => {
      const result = await loadTransactions({ householdId, filters, cursor });
      if (!result.ok) {
        toast.error(errorMessage(result.error));
        return;
      }
      setItems((prev) => {
        const known = new Set(prev.map((i) => i.id));
        return [...prev, ...result.data.items.filter((i) => !known.has(i.id))];
      });
      setCursor(result.data.nextCursor);
    });
  }

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !cursor) return;
    const observer = new IntersectionObserver((entries) => entries[0]?.isIntersecting && loadMore(), {
      rootMargin: "400px",
    });
    observer.observe(node);
    return () => observer.disconnect();
  });

  return (
    <div className="flex flex-col gap-4">
      {groupByDay(items).map((group) => (
        <section key={group.day} aria-labelledby={`day-${group.day}`} className="flex flex-col gap-2">
          <h2
            id={`day-${group.day}`}
            className="flex items-baseline justify-between gap-3 px-1 text-sm font-medium text-muted-foreground"
          >
            <span className="first-letter:uppercase">
              {format.dateTime(dayToDate(group.day), {
                weekday: "short",
                day: "numeric",
                month: "short",
                // The year only when it is not the current one.
                ...(group.day.startsWith(thisYear) ? {} : { year: "numeric" }),
                timeZone: "UTC",
              })}
            </span>
            <span className="whitespace-nowrap tabular-nums">
              {formatMoney(group.net, currency, locale, { signDisplay: "exceptZero" })}
            </span>
          </h2>
          <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface">
            {group.items.map((item) => (
              <TransactionRow key={item.id} item={item} currency={currency} />
            ))}
          </ul>
        </section>
      ))}
      <div ref={sentinel} />
      {cursor ? (
        <Button variant="outline" className="self-center" onClick={loadMore} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {t("loadMore")}
        </Button>
      ) : items.length > 0 ? (
        <p className="text-center text-sm text-muted-foreground">{t("endOfList")}</p>
      ) : null}
    </div>
  );
}
