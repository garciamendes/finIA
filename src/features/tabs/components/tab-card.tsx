"use client";

import { Check, ChevronRight, Loader2, NotebookPen, Plus, X } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ColorIcon } from "@/components/ui/color-dot";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { categoryIcon } from "@/features/categories/icons";
import { MarkPaidButton } from "@/features/transactions/components/payment-status";
import type { PayAccount } from "@/features/transactions/paid";
import { Link, useRouter } from "@/i18n/navigation";
import { dayToDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { deleteTabItem } from "../actions";
import type { Tab } from "../queries";
import { AddTabItemForm } from "./add-tab-item-form";

/**
 * A running tab: its total so far, "Note a purchase", the purchases and "Pay".
 * `variant="entry"` is the version inside the entry page (no link, no pay
 * button: the page has its own payment card).
 */
export function TabCard({
  tab,
  currency,
  today,
  canEdit,
  payAccounts,
  variant = "page",
  initiallyOpen = false,
}: {
  tab: Tab;
  currency: string;
  today: string;
  canEdit: boolean;
  payAccounts: PayAccount[];
  variant?: "page" | "entry";
  /** Show the purchases without a tap. */
  initiallyOpen?: boolean;
}) {
  const t = useTranslations("tabs");
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [adding, setAdding] = useState(false);
  const [showItems, setShowItems] = useState(initiallyOpen);
  const [removing, setRemoving] = useState<string | null>(null);
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  const sameYear = (d: string) => d.slice(0, 4) === today.slice(0, 4);
  const day = (d: string) =>
    format.dateTime(dayToDate(d), {
      weekday: "short",
      day: "numeric",
      month: "short",
      ...(sameYear(d) ? {} : { year: "numeric" }),
      timeZone: "UTC",
    });
  const shortDay = (d: string) =>
    format.dateTime(dayToDate(d), {
      day: "numeric",
      month: "short",
      ...(sameYear(d) ? {} : { year: "numeric" }),
      timeZone: "UTC",
    });
  const open = !tab.paidOn;
  const name = tab.name || tab.category?.name || t("untitled");
  const late = open && tab.dueOn < today;
  const canPay = open && canEdit && !tab.account.isCard;

  async function remove(id: string) {
    setRemoving(id);
    const result = await deleteTabItem({ id }).catch(() => null);
    setRemoving(null);
    if (!result?.ok) toast.error(errorMessage(result ? result.error : "unexpected"));
    else {
      toast.success(t("removed"));
      router.refresh();
    }
  }

  return (
    <section
      className={cn("flex flex-col gap-4", variant === "page" && "rounded-card border bg-surface p-4 shadow-xs")}
      data-testid="tab-card"
      aria-label={name}
    >
      <div className="flex items-start gap-3">
        <ColorIcon
          color={tab.category?.color ?? "amber"}
          icon={tab.category ? categoryIcon(tab.category.icon) : NotebookPen}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          {variant === "page" ? (
            <Link href={`/transactions/${tab.id}`} className="flex items-center gap-1 font-semibold hover:underline">
              <span className="truncate">{name}</span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </Link>
          ) : (
            <span className="font-semibold">{t("entryTitle")}</span>
          )}
          <span className="text-xs text-muted-foreground">
            {t("itemCount", { count: tab.items.length })} ·{" "}
            {open
              ? late
                ? t("wasDue", { date: shortDay(tab.dueOn) })
                : t("dueOn", { date: shortDay(tab.dueOn) })
              : t("paidOn", { date: shortDay(tab.paidOn!) })}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end">
          <span className="text-xs text-muted-foreground">{open ? t("soFar") : t("paidTotal")}</span>
          <span className="text-lg font-bold tabular-nums" data-testid="tab-total">
            {fmt(tab.totalMinor)}
          </span>
        </span>
      </div>

      {open && canEdit ? (
        adding ? (
          <div className="rounded-card border bg-surface-muted/50 p-3">
            <AddTabItemForm
              transactionId={tab.id}
              currency={currency}
              today={today}
              idPrefix={`tab-${tab.id}`}
              onDone={() => setAdding(false)}
              onCancel={() => setAdding(false)}
            />
          </div>
        ) : (
          <div className="flex gap-2">
            <Button className="min-w-0 flex-1" onClick={() => setAdding(true)}>
              <Plus aria-hidden />
              {t("add")}
            </Button>
            {canPay && variant === "page" ? (
              <MarkPaidButton
                entry={{
                  id: tab.id,
                  amountMinor: tab.totalMinor,
                  accountId: tab.account.id,
                  occurredOn: tab.dueOn,
                  paidOn: tab.paidOn,
                  affectsBalance: tab.affectsBalance,
                  awaitingReceipt: tab.awaitingReceipt,
                  label: name,
                }}
                accounts={payAccounts}
                currency={currency}
                today={today}
                amountEditable={false}
                compact
                className="min-h-11 shrink-0"
              />
            ) : null}
          </div>
        )
      ) : null}
      {!open ? (
        <p className="flex items-center gap-2 text-sm text-income">
          <Check className="size-4" aria-hidden />
          {t("paidNote")}
        </p>
      ) : null}

      <div className="flex flex-col">
        <button
          type="button"
          className="flex min-h-10 items-center justify-between text-sm font-medium text-primary"
          aria-expanded={showItems}
          onClick={() => setShowItems((v) => !v)}
        >
          {showItems ? t("hideItems") : t("showItems", { count: tab.items.length })}
          <ChevronRight className={cn("size-4 transition-transform", showItems && "rotate-90")} aria-hidden />
        </button>
        {showItems ? (
          <ul className="flex flex-col divide-y" data-testid="tab-items">
            {tab.items.map((item) => (
              <li key={item.id} className="flex min-h-12 items-center gap-3 py-2">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{item.note || t("purchase")}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {day(item.occurredOn)}
                    {item.createdByName ? ` · ${item.createdByName}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-sm font-semibold tabular-nums">{fmt(item.amountMinor)}</span>
                {open && canEdit && tab.items.length > 1 ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    className="-mr-2 shrink-0 text-muted-foreground"
                    aria-label={t("removeLabel", { amount: fmt(item.amountMinor) })}
                    disabled={removing !== null}
                    onClick={() => remove(item.id)}
                  >
                    {removing === item.id ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}
