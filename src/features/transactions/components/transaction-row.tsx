"use client";

import { ArrowRightLeft, CloudOff, Lock, Paperclip, Repeat, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { ColorIcon } from "@/components/ui/color-dot";
import { categoryIcon } from "@/features/categories/icons";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { TransactionListItem } from "../queries";

export function SignedAmount({
  type,
  amountMinor,
  currency,
  className,
}: {
  type: TransactionListItem["type"];
  amountMinor: number;
  currency: string;
  className?: string;
}) {
  const locale = useLocale();
  // Color is never the only signal: income/expense also carry a +/− sign.
  return (
    <span
      className={cn(
        "font-semibold whitespace-nowrap tabular-nums",
        type === "income" && "text-income",
        type === "expense" && "text-expense",
        className,
      )}
    >
      {type === "income" ? "+" : type === "expense" ? "−" : ""}
      {formatMoney(amountMinor, currency, locale)}
    </span>
  );
}

export function TransactionRow({ item, currency }: { item: TransactionListItem; currency: string }) {
  const t = useTranslations("transactions");
  const title =
    item.description ||
    (item.type === "transfer" ? t("transferTo", { account: item.toAccount?.name ?? "" }) : item.category?.name) ||
    t("uncategorized");
  const subtitle =
    item.type === "transfer"
      ? t("transferRoute", { from: item.account.name, to: item.toAccount?.name ?? "" })
      : [item.description ? item.category?.name : null, item.account.name].filter(Boolean).join(" · ");

  return (
    <li>
      <Link
        href={`/transactions/${item.id}`}
        className="flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-surface-muted"
        data-testid="transaction-row"
      >
        {item.type === "transfer" || !item.category ? (
          <ColorIcon color="slate" icon={item.type === "transfer" ? ArrowRightLeft : categoryIcon("tag")} />
        ) : (
          <ColorIcon color={item.category.color} icon={categoryIcon(item.category.icon)} />
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{title}</span>
          <span className="flex items-center gap-1 truncate text-sm text-muted-foreground">
            {subtitle}
            {item.tags.length ? <span className="truncate"> · #{item.tags.join(" #")}</span> : null}
            {item.attachmentCount > 0 ? (
              <Paperclip className="size-3.5 shrink-0" aria-label={t("hasAttachments")} />
            ) : null}
          </span>
        </span>
        <span className="flex flex-col items-end gap-0.5">
          <SignedAmount
            type={item.type}
            amountMinor={item.amountMinor}
            currency={currency}
            // Not received yet (ADR-059): shown faded, with a word, until someone confirms it.
            className={cn(item.awaitingReceipt && "opacity-60")}
          />
          {item.awaitingReceipt || item.isPrivate || item.split || item.installment || item.recurring ? (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              {item.awaitingReceipt ? (
                <span className="rounded-pill bg-warning/15 px-1.5 py-0.5 font-medium text-foreground">
                  {t("receipt.badge")}
                </span>
              ) : null}
              {item.installment ? (
                <span className="tabular-nums" aria-label={t("installmentOf", item.installment)}>
                  {item.installment.number}/{item.installment.count}
                </span>
              ) : null}
              {item.recurring ? <Repeat className="size-3.5" aria-label={t("badgeRecurring")} /> : null}
              {item.split ? <Users className="size-3.5" aria-label={t("isSplit")} /> : null}
              {item.isPrivate ? <Lock className="size-3.5" aria-label={t("badgePrivate")} /> : null}
            </span>
          ) : null}
        </span>
      </Link>
    </li>
  );
}

export function PendingRow({
  item,
  currency,
}: {
  item: {
    id: string;
    type: TransactionListItem["type"];
    amountMinor: number;
    description?: string | null;
    display: {
      categoryName: string | null;
      categoryIcon: string | null;
      categoryColor: string | null;
      accountName: string;
    };
  };
  currency: string;
}) {
  const t = useTranslations("transactions");
  return (
    <li className="flex min-h-16 items-center gap-3 px-4 py-2 opacity-80" data-testid="pending-row">
      <ColorIcon
        color={item.display.categoryColor ?? "slate"}
        icon={item.type === "transfer" ? ArrowRightLeft : categoryIcon(item.display.categoryIcon ?? "tag")}
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">
          {item.description || item.display.categoryName || t("uncategorized")}
        </span>
        <span className="flex items-center gap-1 text-sm text-muted-foreground">
          <CloudOff className="size-3.5" aria-hidden />
          {t("pendingSync")}
        </span>
      </span>
      <SignedAmount type={item.type} amountMinor={item.amountMinor} currency={currency} />
    </li>
  );
}
