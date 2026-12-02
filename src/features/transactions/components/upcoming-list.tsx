"use client";

import { CalendarClock } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { dayToDate } from "@/lib/dates";
import type { TransactionListItem } from "../queries";
import { groupByDay } from "./transaction-list";
import { TransactionRow } from "./transaction-row";

/** Entries dated in the coming weeks, soonest first, shown above the history. */
export function UpcomingTransactions({ items, currency }: { items: TransactionListItem[]; currency: string }) {
  const t = useTranslations("transactions");
  const format = useFormatter();
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="upcoming-title" className="flex flex-col gap-2">
      <h2 id="upcoming-title" className="flex items-center gap-2 px-1 text-sm font-semibold">
        <CalendarClock className="size-4 text-muted-foreground" aria-hidden />
        {t("upcomingTitle")}
      </h2>
      {groupByDay(items).map((group) => (
        <div key={group.day} className="flex flex-col gap-1.5">
          <h3 className="px-1 text-xs font-medium text-muted-foreground first-letter:uppercase">
            {format.dateTime(dayToDate(group.day), {
              weekday: "short",
              day: "numeric",
              month: "short",
              timeZone: "UTC",
            })}
          </h3>
          <ul className="flex flex-col divide-y overflow-hidden rounded-card border border-dashed bg-surface">
            {group.items.map((item) => (
              <TransactionRow key={item.id} item={item} currency={currency} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
