"use client";

import { AlertTriangle, ArrowLeft, Check, Copy, Sparkles } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { ColorIcon } from "@/components/ui/color-dot";
import { SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { categoryIcon } from "@/features/categories/icons";
import type { QuickEntryAccount, QuickEntryCategory } from "@/features/transactions/components/quick-entry/types";
import { dayToDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { EntryEdit } from "../entry";
import type { AssistResult } from "./entry-assist";

export type ProposalValues = {
  type: "expense" | "income";
  amountMinor: number;
  occurredOn: string;
  description: string;
  categoryId: string | null;
  accountId: string;
};

export function proposalValues(result: AssistResult, defaultAccountId: string): ProposalValues {
  if (result.kind === "receipt") {
    const p = result.proposal;
    return {
      type: "expense",
      amountMinor: p.totalMinor,
      occurredOn: p.occurredOn,
      description: p.description,
      categoryId: p.categoryId,
      accountId: p.accountId ?? defaultAccountId,
    };
  }
  const p = result.proposal;
  return {
    type: p.type,
    amountMinor: p.amountMinor,
    occurredOn: p.occurredOn,
    description: p.description,
    categoryId: p.categoryId,
    accountId: p.accountId ?? defaultAccountId,
  };
}

/** The AI's proposal, shown for one-tap confirmation. Every value is editable through "Adjust". */
export function ProposalCard({
  result,
  values,
  categories,
  accounts,
  currency,
  saving,
  onConfirm,
  onAdjust,
  onCancel,
}: {
  result: AssistResult;
  values: ProposalValues;
  categories: QuickEntryCategory[];
  accounts: QuickEntryAccount[];
  currency: string;
  saving: boolean;
  onConfirm: () => void;
  onAdjust: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("ai.entry");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const category = categories.find((c) => c.id === values.categoryId);
  const account = accounts.find((a) => a.id === values.accountId);
  const source = result.proposal.categorySource;
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const receipt = result.kind === "receipt" ? result.proposal : null;
  const itemsDiffer = receipt?.itemsTotalMinor != null && receipt.itemsTotalMinor !== receipt.totalMinor;

  return (
    <div className="flex flex-col gap-4" data-testid="ai-proposal">
      <div className="flex items-center gap-2 pr-10">
        <Button size="icon" variant="ghost" onClick={onCancel} aria-label={tc("back")}>
          <ArrowLeft aria-hidden />
        </Button>
        <div className="flex flex-col">
          <SheetTitle className="pr-0">{t("proposalTitle")}</SheetTitle>
          <SheetDescription className="flex items-center gap-1 text-xs">
            <Sparkles className="size-3.5" aria-hidden />
            {t("proposalHint")}
          </SheetDescription>
        </div>
      </div>

      <dl className="flex flex-col divide-y rounded-card border">
        <Row label={t("amount")}>
          <span
            className={cn(
              "text-xl font-semibold tabular-nums",
              values.type === "expense" ? "text-expense" : "text-income",
            )}
            data-testid="ai-proposal-amount"
          >
            {values.type === "expense" ? "−" : "+"}
            {money(values.amountMinor)}
          </span>
        </Row>
        <Row label={t("what")}>{values.description || "—"}</Row>
        <Row label={t("date")}>
          {format.dateTime(dayToDate(values.occurredOn), { dateStyle: "medium", timeZone: "UTC" })}
        </Row>
        <Row label={t("category")}>
          {category ? (
            <span className="flex items-center gap-2">
              <ColorIcon color={category.color} icon={categoryIcon(category.icon)} size="sm" />
              <span className="flex flex-col">
                <span>{category.name}</span>
                {source ? <span className="text-xs text-muted-foreground">{t(`source.${source}`)}</span> : null}
              </span>
            </span>
          ) : (
            <span className="text-muted-foreground">{t("noCategory")}</span>
          )}
        </Row>
        <Row label={t("account")}>
          <span className="flex flex-col">
            <span>{account?.name ?? "—"}</span>
            {receipt?.payment ? (
              <span className="text-xs text-muted-foreground">{t(`payment.${receipt.payment}`)}</span>
            ) : null}
          </span>
        </Row>
      </dl>

      {receipt?.possibleDuplicate ? (
        <p
          className="flex items-start gap-2 rounded-card border border-warning/40 bg-warning/10 px-3 py-2 text-xs"
          data-testid="ai-proposal-duplicate"
        >
          <Copy className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {t("possibleDuplicate", {
            what: receipt.possibleDuplicate.description || t("anEntry"),
            date: format.dateTime(dayToDate(receipt.possibleDuplicate.occurredOn), {
              day: "numeric",
              month: "short",
              timeZone: "UTC",
            }),
          })}
        </p>
      ) : null}
      {receipt && receipt.items.length > 0 ? (
        <details className="rounded-card border px-4 py-2 text-sm">
          <summary className="min-h-9 cursor-pointer py-2 font-medium">
            {t("items", { count: receipt.items.length })}
          </summary>
          <ul className="flex flex-col gap-1 pb-2">
            {receipt.items.map((item, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span className="truncate">{item.description}</span>
                <span className="tabular-nums">{money(item.amountMinor)}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {itemsDiffer ? (
        <p className="flex items-start gap-2 text-xs text-muted-foreground">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          {t("itemsDiffer", { items: money(receipt!.itemsTotalMinor!), total: money(receipt!.totalMinor) })}
        </p>
      ) : null}
      {receipt ? (
        <p className="text-xs text-muted-foreground">
          {t(result.kind === "receipt" && result.file.type === "application/pdf" ? "pdfAttached" : "receiptAttached")}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={onAdjust} disabled={saving}>
          {t("adjust")}
        </Button>
        <Button onClick={onConfirm} disabled={saving || !account} data-testid="ai-proposal-confirm">
          <Check aria-hidden />
          {t("confirm")}
        </Button>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 px-4 py-2">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-right text-sm font-medium">{children}</dd>
    </div>
  );
}

/** "editar padaria para 30": the entry it changes, before and after, for one-tap confirmation (ADR-058). */
export function EditProposalCard({
  edit,
  currency,
  saving,
  onConfirm,
  onAsNew,
  onDecline,
  onCancel,
}: {
  edit: EntryEdit;
  currency: string;
  saving: boolean;
  onConfirm: () => void;
  onAsNew: () => void;
  /** "No" to turning a plain expense into a running tab: nothing is noted. */
  onDecline: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations("ai.entry");
  const tc = useTranslations("common");
  const locale = useLocale();
  const format = useFormatter();
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const sign = edit.type === "expense" ? "−" : "+";
  const tab = edit.tab !== null;
  const convert = edit.tab?.convert === true;
  const day = (iso: string) => format.dateTime(dayToDate(iso), { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <div className="flex flex-col gap-4" data-testid="ai-edit-proposal">
      <div className="flex items-center gap-2 pr-10">
        <Button size="icon" variant="ghost" onClick={onCancel} aria-label={tc("back")}>
          <ArrowLeft aria-hidden />
        </Button>
        <div className="flex flex-col">
          <SheetTitle className="pr-0">{convert ? t("convertTitle") : tab ? t("tabTitle") : t("editTitle")}</SheetTitle>
          <SheetDescription className="text-xs">
            {convert
              ? t("convertHint", {
                  description: edit.description,
                  date: day(edit.occurredOn),
                  current: money(edit.fromMinor),
                })
              : t(tab ? "tabHint" : "editHint", { description: edit.description, date: day(edit.occurredOn) })}
          </SheetDescription>
        </div>
      </div>
      {convert ? (
        <p className="text-sm font-medium" data-testid="ai-convert-question">
          {t("convertQuestion", { description: edit.description })}
        </p>
      ) : null}
      <dl className="flex flex-col divide-y rounded-card border">
        {tab ? (
          <Row label={t("tabPurchase")}>
            <span className="text-xl font-semibold text-expense tabular-nums" data-testid="ai-tab-purchase">
              +{money(edit.toMinor - edit.fromMinor)}
            </span>
          </Row>
        ) : null}
        <Row label={tab ? t("tabBefore") : t("editFrom")}>
          <span className="text-muted-foreground tabular-nums line-through">
            {sign}
            {money(edit.fromMinor)}
          </span>
        </Row>
        <Row label={tab ? t("tabTotal") : t("editTo")}>
          <span
            className={cn(
              "tabular-nums",
              tab ? "font-semibold" : "text-xl font-semibold",
              edit.type === "expense" ? "text-expense" : "text-income",
            )}
            data-testid="ai-edit-amount"
          >
            {sign}
            {money(edit.toMinor)}
          </span>
        </Row>
      </dl>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={convert ? onDecline : onAsNew} disabled={saving}>
          {convert ? t("convertDecline") : t("editAsNew")}
        </Button>
        <Button onClick={onConfirm} disabled={saving} data-testid="ai-edit-confirm">
          <Check aria-hidden />
          {convert ? t("convertConfirm") : tab ? t("tabConfirm") : t("editConfirm")}
        </Button>
      </div>
    </div>
  );
}
