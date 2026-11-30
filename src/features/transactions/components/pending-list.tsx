"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { listPending, QUEUE_EVENT, type PendingTransaction } from "../offline-queue";
import { PendingRow } from "./transaction-row";

/** Entries saved offline that are waiting to sync. */
export function PendingList({ householdId, currency }: { householdId: string; currency: string }) {
  const t = useTranslations("transactions");
  const [items, setItems] = useState<PendingTransaction[]>([]);

  useEffect(() => {
    let active = true;
    const load = () => listPending(householdId).then((list) => active && setItems(list));
    void load();
    window.addEventListener(QUEUE_EVENT, load);
    return () => {
      active = false;
      window.removeEventListener(QUEUE_EVENT, load);
    };
  }, [householdId]);

  if (items.length === 0) return null;
  return (
    <section aria-label={t("pendingTitle")} className="flex flex-col gap-2">
      <h2 className="px-1 text-sm font-medium text-muted-foreground">{t("pendingTitle")}</h2>
      <ul className="flex flex-col divide-y overflow-hidden rounded-card border border-dashed bg-surface">
        {items.map((item) => (
          <PendingRow key={item.id} item={item} currency={currency} />
        ))}
      </ul>
    </section>
  );
}
