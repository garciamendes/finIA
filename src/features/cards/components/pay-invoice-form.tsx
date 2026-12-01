"use client";

import { Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { minorToInput, parseAmount } from "@/lib/money";
import { payInvoice } from "../actions";

export function PayInvoiceForm({
  householdId,
  cardAccountId,
  month,
  remainingMinor,
  accounts,
  currency,
  today,
}: {
  householdId: string;
  cardAccountId: string;
  month: string;
  remainingMinor: number;
  accounts: Array<{ id: string; name: string }>;
  currency: string;
  today: string;
}) {
  const t = useTranslations("invoices");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [fromAccountId, setFromAccountId] = useState(accounts[0]?.id ?? "");
  const [amount, setAmount] = useState(minorToInput(remainingMinor, currency, locale));
  const [paidOn, setPaidOn] = useState(today);
  const [saving, setSaving] = useState(false);
  const amountMinor = parseAmount(amount, currency);

  if (accounts.length === 0) return <p className="text-sm text-muted-foreground">{t("noPayFrom")}</p>;

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!amountMinor || amountMinor <= 0) return;
        setSaving(true);
        try {
          const result = await payInvoice({
            id: crypto.randomUUID(),
            householdId,
            cardAccountId,
            fromAccountId,
            month,
            amountMinor,
            paidOn,
          });
          if (!result.ok) toast.error(errorMessage(result.error));
          else {
            toast.success(t("paid"));
            router.refresh();
          }
        } catch {
          toast.error(errorMessage("unexpected"));
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pay-from">{t("payFrom")}</Label>
          <NativeSelect id="pay-from" value={fromAccountId} onChange={(e) => setFromAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pay-amount">{t("payAmount")}</Label>
          <Input
            id="pay-amount"
            inputMode="decimal"
            value={amount}
            aria-invalid={amountMinor === null || amountMinor <= 0}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="pay-date">{t("payDate")}</Label>
          <Input
            id="pay-date"
            type="date"
            required
            value={paidOn}
            onChange={(e) => setPaidOn(e.target.value || today)}
          />
        </div>
      </div>
      <Button type="submit" disabled={saving || !amountMinor || amountMinor <= 0} className="self-start">
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {t("pay")}
      </Button>
    </form>
  );
}
