"use client";

import { Loader2, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { formatMoney, parseAmount } from "@/lib/money";
import { addTabItem } from "../actions";

/** Notes one purchase on a tab: amount, what it was (optional) and the day. */
export function AddTabItemForm({
  transactionId,
  currency,
  today,
  onDone,
  onCancel,
  idPrefix,
}: {
  transactionId: string;
  currency: string;
  today: string;
  onDone?: () => void;
  onCancel?: () => void;
  /** Keeps input ids unique when several forms are on one page. */
  idPrefix: string;
}) {
  const t = useTranslations("tabs");
  const tc = useTranslations("common");
  const tv = useTranslations("validation");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [day, setDay] = useState(today);
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const amountMinor = parseAmount(amount, currency);
  const invalid = amountMinor === null || amountMinor <= 0;

  return (
    <form
      className="flex flex-col gap-3"
      data-testid="tab-add-form"
      onSubmit={async (e) => {
        e.preventDefault();
        setTouched(true);
        if (invalid || saving) return;
        setSaving(true);
        const result = await addTabItem({ transactionId, amountMinor, occurredOn: day || today, note }).catch(
          () => null,
        );
        setSaving(false);
        if (!result?.ok) {
          toast.error(errorMessage(result ? result.error : "unexpected"));
          return;
        }
        toast.success(
          t("added", {
            amount: formatMoney(amountMinor, currency, locale),
            total: formatMoney(result.data.totalMinor, currency, locale),
          }),
        );
        setAmount("");
        setNote("");
        setTouched(false);
        router.refresh();
        onDone?.();
      }}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-amount`}>{t("amount")}</Label>
          <Input
            id={`${idPrefix}-amount`}
            inputMode="decimal"
            autoFocus
            placeholder="0,00"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={touched && invalid}
            className="tabular-nums"
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-note`}>{t("note")}</Label>
          <Input
            id={`${idPrefix}-note`}
            maxLength={120}
            placeholder={t("notePlaceholder")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </div>
      {touched && invalid ? <p className="text-sm text-destructive">{tv("amountInvalid")}</p> : null}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-day`}>{t("day")}</Label>
        <Input id={`${idPrefix}-day`} type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" className="flex-1" disabled={saving}>
          {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Plus aria-hidden />}
          {t("addSubmit")}
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel}>
            {tc("cancel")}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
