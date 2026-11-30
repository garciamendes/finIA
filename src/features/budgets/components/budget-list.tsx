"use client";

import { Pencil } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ColorIcon } from "@/components/ui/color-dot";
import { Input } from "@/components/ui/input";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { categoryIcon } from "@/features/categories/icons";
import { useRouter } from "@/i18n/navigation";
import { formatMoney, minorToInput, parseAmount } from "@/lib/money";
import { cn } from "@/lib/utils";
import { setBudget } from "../actions";
import type { BudgetLine } from "../queries";

export function BudgetList({
  lines,
  householdId,
  month,
  currency,
  canManage,
}: {
  lines: BudgetLine[];
  householdId: string;
  month: string;
  currency: string;
  canManage: boolean;
}) {
  return (
    <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface">
      {lines.map((line) => (
        <BudgetRow
          key={line.categoryId}
          line={line}
          householdId={householdId}
          month={month}
          currency={currency}
          canManage={canManage}
        />
      ))}
    </ul>
  );
}

function BudgetRow({
  line,
  householdId,
  month,
  currency,
  canManage,
}: {
  line: BudgetLine;
  householdId: string;
  month: string;
  currency: string;
  canManage: boolean;
}) {
  const t = useTranslations("budgets");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(line.budgetMinor ? minorToInput(line.budgetMinor, currency, locale) : "");
  const [saving, setSaving] = useState(false);
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  const inputId = `budget-${line.categoryId}`;
  const parsed = value.trim() === "" ? 0 : parseAmount(value, currency);

  async function save() {
    if (parsed === null) return;
    setSaving(true);
    try {
      const result = await setBudget({ householdId, categoryId: line.categoryId, month, amountMinor: parsed });
      if (!result.ok) toast.error(errorMessage(result.error));
      else {
        toast.success(t("saved"));
        setEditing(false);
        router.refresh();
      }
    } catch {
      toast.error(errorMessage("unexpected"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 px-4 py-3" data-testid="budget-row">
      <div className="flex items-center gap-3">
        <ColorIcon color={line.color} icon={categoryIcon(line.icon)} size="sm" />
        <span className="min-w-0 flex-1 truncate font-medium">{line.name}</span>
        {line.budgetMinor !== null && line.level !== "ok" ? (
          <Badge variant={line.level === "over" ? "expense" : "warning"}>
            {line.level === "over" ? t("over") : t("warning")}
          </Badge>
        ) : null}
        {canManage && !editing ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setEditing(true)}
            aria-label={t("edit", { category: line.name })}
          >
            <Pencil aria-hidden />
          </Button>
        ) : null}
      </div>
      {editing ? (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="flex flex-1 flex-col gap-1">
            <label htmlFor={inputId} className="text-sm">
              {t("amountLabel", { category: line.name })}
            </label>
            <Input
              id={inputId}
              inputMode="decimal"
              autoFocus
              value={value}
              placeholder={t("noBudgetPlaceholder")}
              aria-invalid={parsed === null}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={saving || parsed === null}>
            {tc("save")}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
            {tc("cancel")}
          </Button>
        </form>
      ) : null}
      {line.budgetMinor !== null ? (
        <>
          <div
            className="h-2 overflow-hidden rounded-pill bg-surface-muted"
            role="meter"
            aria-label={t("meter", { category: line.name })}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(line.percent, 100)}
            aria-valuetext={t("percentUsed", { percent: line.percent })}
          >
            <div
              className={cn(
                "h-full",
                line.level === "over" ? "bg-expense" : line.level === "warning" ? "bg-warning" : "bg-primary",
              )}
              style={{ width: `${Math.min(100, line.percent)}%` }}
            />
          </div>
          <p className="flex justify-between text-sm text-muted-foreground tabular-nums">
            <span>{t("spentOf", { spent: fmt(line.spentMinor), budget: fmt(line.budgetMinor) })}</span>
            <span>
              {line.spentMinor <= line.budgetMinor
                ? t("left", { amount: fmt(line.budgetMinor - line.spentMinor) })
                : t("overBy", { amount: fmt(line.spentMinor - line.budgetMinor) })}
            </span>
          </p>
        </>
      ) : (
        <p className="text-sm text-muted-foreground tabular-nums">{t("noBudget", { spent: fmt(line.spentMinor) })}</p>
      )}
    </li>
  );
}
