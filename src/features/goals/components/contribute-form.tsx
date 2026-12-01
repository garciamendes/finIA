"use client";

import { Loader2, Minus, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { formatMoney, minorToInput, parseAmount } from "@/lib/money";
import { cn } from "@/lib/utils";
import { contribute } from "../actions";
import { Celebration } from "./celebration";

/** Put money in or take it out. Shows a celebration when this completes the goal. */
export function ContributeForm({
  householdId,
  goalId,
  goalName,
  savedMinor,
  suggestedMinor,
  currency,
  today,
}: {
  householdId: string;
  goalId: string;
  goalName: string;
  savedMinor: number;
  suggestedMinor: number | null;
  currency: string;
  today: string;
}) {
  const t = useTranslations("goals");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [direction, setDirection] = useState<"in" | "out">("in");
  const [amount, setAmount] = useState(suggestedMinor ? minorToInput(suggestedMinor, currency, locale) : "");
  const [day, setDay] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const parsed = parseAmount(amount, currency);
  const tooMuch = direction === "out" && parsed !== null && parsed > savedMinor;
  const valid = parsed !== null && parsed > 0 && !tooMuch;

  return (
    <>
      <form
        className="flex flex-col gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid || parsed === null) return;
          setSaving(true);
          try {
            const result = await contribute({
              id: crypto.randomUUID(),
              householdId,
              goalId,
              amountMinor: direction === "in" ? parsed : -parsed,
              contributedOn: day,
              note,
            });
            if (!result.ok) toast.error(errorMessage(result.error));
            else {
              const formatted = formatMoney(parsed, currency, locale);
              toast.success(
                direction === "in" ? t("added", { amount: formatted }) : t("withdrawn", { amount: formatted }),
              );
              if (result.data.completed) setCelebrate(true);
              setNote("");
              router.refresh();
            }
          } catch {
            toast.error(errorMessage("unexpected"));
          } finally {
            setSaving(false);
          }
        }}
      >
        <div
          role="radiogroup"
          aria-label={t("direction")}
          className="grid grid-cols-2 gap-1 rounded-pill bg-surface-muted p-1"
        >
          {(["in", "out"] as const).map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={direction === d}
              disabled={d === "out" && savedMinor <= 0}
              onClick={() => setDirection(d)}
              className={cn(
                "flex min-h-11 items-center justify-center gap-1.5 rounded-pill text-sm font-medium disabled:opacity-50",
                direction === d ? "bg-surface shadow-sm" : "text-muted-foreground",
              )}
            >
              {d === "in" ? <Plus className="size-4" aria-hidden /> : <Minus className="size-4" aria-hidden />}
              {d === "in" ? t("addMoney") : t("withdraw")}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="contribution-amount">{t("amount")}</Label>
            <Input
              id="contribution-amount"
              inputMode="decimal"
              value={amount}
              aria-invalid={amount !== "" && !valid}
              aria-describedby="contribution-hint"
              onChange={(e) => setAmount(e.target.value)}
            />
            <span id="contribution-hint" className={cn("text-xs", tooMuch ? "text-expense" : "text-muted-foreground")}>
              {tooMuch
                ? t("withdrawTooMuch", { amount: formatMoney(savedMinor, currency, locale) })
                : suggestedMinor
                  ? t("suggestedHint", { amount: formatMoney(suggestedMinor, currency, locale) })
                  : t("amountHint")}
            </span>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="contribution-date">{t("date")}</Label>
            <Input
              id="contribution-date"
              type="date"
              required
              max={today}
              value={day}
              onChange={(e) => setDay(e.target.value || today)}
            />
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="contribution-note">{t("note")}</Label>
          <Input id="contribution-note" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <Button type="submit" disabled={saving || !valid} className="self-start">
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {direction === "in" ? t("addMoney") : t("withdraw")}
        </Button>
      </form>
      {celebrate ? <Celebration goalName={goalName} onClose={() => setCelebrate(false)} /> : null}
    </>
  );
}
