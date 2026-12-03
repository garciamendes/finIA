"use client";

import { Check, Loader2, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { celebrate } from "@/lib/celebrate";
import { minorToInput, parseAmount } from "@/lib/money";
import { deleteSettlement, recordSettlement } from "../actions";
import { ReceiptPicker, uploadSettlementReceipt, useReceiptErrorMessage } from "./settlement-receipt";

/** "Settle up" on one debt: defaults to the full amount, can be partial, proof optional. */
export function SettleUp({
  householdId,
  fromUserId,
  toUserId,
  amountMinor,
  currency,
  today,
  label,
}: {
  householdId: string;
  fromUserId: string;
  toUserId: string;
  amountMinor: number;
  currency: string;
  today: string;
  label: string;
}) {
  const t = useTranslations("splits");
  const tc = useTranslations("common");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(minorToInput(amountMinor, currency, locale));
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const receiptError = useReceiptErrorMessage();
  const parsed = parseAmount(amount, currency);
  const valid = parsed !== null && parsed > 0 && parsed <= amountMinor;
  const inputId = `settle-${fromUserId}-${toUserId}`;

  if (!open)
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} aria-label={label}>
        <Check aria-hidden />
        {t("settleUp")}
      </Button>
    );

  return (
    <form
      className="flex w-full flex-wrap items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid) return;
        setSaving(true);
        try {
          const id = crypto.randomUUID();
          const result = await recordSettlement({
            id,
            householdId,
            fromUserId,
            toUserId,
            amountMinor: parsed,
            settledOn: today,
          });
          if (!result.ok) toast.error(errorMessage(result.error));
          else {
            const uploadError = file ? await uploadSettlementReceipt(id, file) : null;
            if (uploadError) toast.error(t("receiptFailed", { reason: receiptError(uploadError) }));
            else toast.success(t("settled"), { description: t("settledCheer") });
            celebrate();
            setOpen(false);
            setFile(null);
            router.refresh();
          }
        } catch {
          toast.error(errorMessage("unexpected"));
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="flex min-w-32 flex-1 flex-col gap-1.5">
        <Label htmlFor={inputId}>{t("settleAmount")}</Label>
        <Input
          id={inputId}
          inputMode="decimal"
          autoFocus
          value={amount}
          aria-invalid={!valid}
          onChange={(e) => setAmount(e.target.value)}
        />
      </div>
      <div className="w-full">
        <ReceiptPicker file={file} onChange={setFile} />
      </div>
      <Button type="submit" size="sm" disabled={saving || !valid}>
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {t("confirmSettle")}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
        {tc("cancel")}
      </Button>
    </form>
  );
}

export function DeleteSettlement({ id, label }: { id: string; label: string }) {
  const t = useTranslations("splits");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="icon"
      variant="ghost"
      aria-label={label}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const result = await deleteSettlement({ id });
          if (!result.ok) toast.error(errorMessage(result.error));
          else {
            toast.success(t("settlementDeleted"));
            router.refresh();
          }
        } catch {
          toast.error(errorMessage("unexpected"));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Trash2 aria-hidden />
    </Button>
  );
}
