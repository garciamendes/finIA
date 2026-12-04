"use client";

import { Loader2, Minus, Plus, RefreshCw } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { celebrate } from "@/lib/celebrate";
import { formatMoney, minorToInput, parseAmount } from "@/lib/money";
import { cn } from "@/lib/utils";
import { recordInvestmentEntry } from "../actions";

type Move = "none" | "in" | "out";

/**
 * Update what an investment is worth, optionally with money put in or taken
 * out. Typing a deposit or withdrawal suggests the new value (last value ± the
 * amount) until the value is typed by hand.
 */
export function EntryForm({
  householdId,
  investmentId,
  lastValueMinor,
  currency,
  today,
}: {
  householdId: string;
  investmentId: string;
  lastValueMinor: number;
  currency: string;
  today: string;
}) {
  const t = useTranslations("wealth");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [move, setMove] = useState<Move>("none");
  const [amount, setAmount] = useState("");
  const [value, setValue] = useState("");
  const [valueTouched, setValueTouched] = useState(false);
  const [day, setDay] = useState(today);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const amountMinor = move === "none" ? 0 : parseAmount(amount, currency);
  const signed = amountMinor === null ? null : move === "out" ? -amountMinor : amountMinor;
  const suggested = signed === null ? null : Math.max(0, lastValueMinor + signed);
  const shownValue =
    valueTouched || move === "none" || suggested === null || amount === ""
      ? value
      : minorToInput(suggested, currency, locale);
  const valueMinor = parseAmount(shownValue, currency);
  const valid = valueMinor !== null && signed !== null && (move === "none" || (amountMinor ?? 0) > 0);

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || valueMinor === null || signed === null) return;
        setSaving(true);
        try {
          const result = await recordInvestmentEntry({
            id: crypto.randomUUID(),
            householdId,
            investmentId,
            enteredOn: day,
            valueMinor,
            contributedMinor: signed,
            note,
          });
          if (!result.ok) toast.error(errorMessage(result.error));
          else {
            toast.success(t("entrySaved", { amount: formatMoney(valueMinor, currency, locale) }));
            if (valueMinor > lastValueMinor && move !== "out") celebrate();
            setAmount("");
            setValue("");
            setValueTouched(false);
            setNote("");
            setMove("none");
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
        aria-label={t("moveLabel")}
        className="grid grid-cols-3 gap-1 rounded-pill bg-surface-muted p-1"
      >
        {(["none", "in", "out"] as const).map((m) => {
          const Icon = m === "none" ? RefreshCw : m === "in" ? Plus : Minus;
          return (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={move === m}
              onClick={() => setMove(m)}
              className={cn(
                "flex min-h-11 items-center justify-center gap-1.5 rounded-pill px-1 text-sm font-medium whitespace-nowrap",
                move === m ? "bg-surface shadow-sm" : "text-muted-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              {t(`moves.${m}`)}
            </button>
          );
        })}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {move === "none" ? null : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="entry-amount">{move === "in" ? t("depositAmount") : t("withdrawalAmount")}</Label>
            <Input
              id="entry-amount"
              inputMode="decimal"
              value={amount}
              aria-invalid={amount !== "" && !(amountMinor && amountMinor > 0)}
              onChange={(e) => setAmount(e.target.value)}
              className="tabular-nums"
            />
          </div>
        )}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entry-value">{t("newValue")}</Label>
          <Input
            id="entry-value"
            inputMode="decimal"
            required
            value={shownValue}
            aria-invalid={shownValue !== "" && valueMinor === null}
            aria-describedby="entry-value-hint"
            onChange={(e) => {
              setValueTouched(true);
              setValue(e.target.value);
            }}
            className="tabular-nums"
          />
          <span id="entry-value-hint" className="text-xs text-muted-foreground">
            {t("lastValue", { amount: formatMoney(lastValueMinor, currency, locale) })}
          </span>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="entry-date">{t("date")}</Label>
          <Input
            id="entry-date"
            type="date"
            required
            max={today}
            value={day}
            onChange={(e) => setDay(e.target.value || today)}
          />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="entry-note">{t("note")}</Label>
        <Input id="entry-note" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <Button type="submit" disabled={saving || !valid} className="self-start">
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {t("saveEntry")}
      </Button>
    </form>
  );
}
