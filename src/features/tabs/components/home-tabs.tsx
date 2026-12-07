"use client";

import { NotebookPen, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ColorIcon } from "@/components/ui/color-dot";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { categoryIcon } from "@/features/categories/icons";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/money";
import type { Tab } from "../queries";
import { AddTabItemForm } from "./add-tab-item-form";

/** Home: open tabs with their running totals and a "+" to note a purchase right there. */
export function HomeTabs({
  tabs,
  editable,
  currency,
  today,
}: {
  tabs: Tab[];
  /** Ids of the tabs the user may add to. */
  editable: string[];
  currency: string;
  today: string;
}) {
  const t = useTranslations("tabs");
  const tc = useTranslations("common");
  const locale = useLocale();
  const [adding, setAdding] = useState<Tab | null>(null);
  const [session, setSession] = useState(0);
  if (tabs.length === 0) return null;
  const name = (tab: Tab) => tab.name || tab.category?.name || t("untitled");

  return (
    <section className="flex flex-col gap-2" aria-labelledby="home-tabs-heading" data-testid="home-tabs">
      <div className="flex items-center justify-between px-1">
        <h2 id="home-tabs-heading" className="text-base font-semibold">
          {t("homeTitle")}
        </h2>
        <Link href="/tabs" className="text-sm font-medium text-primary">
          {t("seeAll")}
        </Link>
      </div>
      <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface shadow-xs">
        {tabs.map((tab) => (
          <li key={tab.id} className="flex min-h-16 items-center gap-3 px-4 py-2">
            <ColorIcon
              color={tab.category?.color ?? "amber"}
              icon={tab.category ? categoryIcon(tab.category.icon) : NotebookPen}
            />
            <Link href="/tabs" className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{name(tab)}</span>
              <span className="truncate text-xs text-muted-foreground">
                {t("itemCount", { count: tab.items.length })}
              </span>
            </Link>
            <span className="shrink-0 font-semibold tabular-nums">{formatMoney(tab.totalMinor, currency, locale)}</span>
            {editable.includes(tab.id) ? (
              <Button
                size="icon"
                variant="outline"
                className="-mr-1 shrink-0"
                aria-label={t("addTo", { name: name(tab) })}
                onClick={() => {
                  setSession((s) => s + 1);
                  setAdding(tab);
                }}
              >
                <Plus aria-hidden />
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <Sheet open={adding !== null} onOpenChange={(open) => !open && setAdding(null)}>
        <SheetContent closeLabel={tc("close")} aria-describedby={undefined}>
          <SheetTitle>{adding ? t("addTitle", { name: name(adding) }) : ""}</SheetTitle>
          {adding ? (
            <>
              <p className="-mt-2 text-sm text-muted-foreground">
                {t("soFarSentence", { amount: formatMoney(adding.totalMinor, currency, locale) })}
              </p>
              <AddTabItemForm
                key={session}
                transactionId={adding.id}
                currency={currency}
                today={today}
                idPrefix="home-tab"
                onDone={() => setAdding(null)}
              />
            </>
          ) : null}
        </SheetContent>
      </Sheet>
    </section>
  );
}
