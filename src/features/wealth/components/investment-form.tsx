"use client";

import { Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ColorPicker } from "@/components/ui/color-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { INVESTMENT_KINDS, type COLOR_KEYS } from "@/db/schema";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { minorToInput, parseAmount } from "@/lib/money";
import { createInvestment, updateInvestment } from "../actions";

type Kind = (typeof INVESTMENT_KINDS)[number];
type Color = (typeof COLOR_KEYS)[number];

/** Create an investment (with what it is worth today) or edit its name, kind and color. */
export function InvestmentForm({
  householdId,
  currency,
  today,
  ownershipOptions,
  investment,
}: {
  householdId: string;
  currency: string;
  today: string;
  /** Which ownerships the user may create (from the capability map). */
  ownershipOptions: Array<"shared" | "personal">;
  investment?: { id: string; name: string; kind: Kind; color: Color };
}) {
  const t = useTranslations("wealth");
  const tc = useTranslations("common");
  const tAccounts = useTranslations("accounts");
  const tColors = useTranslations("colors");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [pending, setPending] = useState(false);
  const [name, setName] = useState(investment?.name ?? "");
  const [kind, setKind] = useState<Kind>(investment?.kind ?? "fixed_income");
  const [color, setColor] = useState<Color>(investment?.color ?? "teal");
  const [ownership, setOwnership] = useState<"shared" | "personal">(ownershipOptions[0] ?? "personal");
  const [value, setValue] = useState("");
  const [invested, setInvested] = useState("");
  const [day, setDay] = useState(today);
  const valueMinor = parseAmount(value, currency);
  const investedMinor = invested.trim() === "" ? valueMinor : parseAmount(invested, currency);
  const invalid = !name.trim() || (!investment && (valueMinor === null || investedMinor === null || investedMinor < 0));

  async function submit() {
    if (invalid) return;
    setPending(true);
    try {
      if (investment) {
        const result = await updateInvestment({ id: investment.id, name, kind, color });
        if (!result.ok) toast.error(errorMessage(result.error));
        else {
          toast.success(t("saved"));
          router.refresh();
        }
        return;
      }
      const id = crypto.randomUUID();
      const result = await createInvestment({
        id,
        householdId,
        ownership,
        name,
        kind,
        color,
        valueMinor,
        investedMinor,
        enteredOn: day,
      });
      if (!result.ok) {
        toast.error(errorMessage(result.error));
        return;
      }
      toast.success(t("created"));
      router.push(`/wealth/${id}`);
      router.refresh();
    } catch {
      toast.error(errorMessage("unexpected"));
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <fieldset className="flex flex-col gap-4" disabled={pending}>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="investment-name">{t("name")}</Label>
          <Input
            id="investment-name"
            value={name}
            maxLength={60}
            required
            placeholder={t("namePlaceholder")}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="investment-kind">{t("kind")}</Label>
            <NativeSelect id="investment-kind" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              {INVESTMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`kinds.${k}`)}
                </option>
              ))}
            </NativeSelect>
          </div>
          {investment ? null : (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="investment-ownership">{t("ownership")}</Label>
              <NativeSelect
                id="investment-ownership"
                value={ownership}
                disabled={ownershipOptions.length < 2}
                onChange={(e) => setOwnership(e.target.value as "shared" | "personal")}
                aria-describedby="investment-ownership-help"
              >
                {ownershipOptions.map((v) => (
                  <option key={v} value={v}>
                    {tAccounts(`ownerships.${v}`)}
                  </option>
                ))}
              </NativeSelect>
              <p id="investment-ownership-help" className="text-sm text-muted-foreground">
                {t(`ownershipHelp.${ownership}`)}
              </p>
            </div>
          )}
        </div>
        {investment ? null : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="investment-value">{t("valueToday")}</Label>
                <Input
                  id="investment-value"
                  inputMode="decimal"
                  value={value}
                  required
                  placeholder={minorToInput(0, currency, locale)}
                  aria-invalid={value !== "" && valueMinor === null}
                  onChange={(e) => setValue(e.target.value)}
                  className="tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="investment-invested">{t("investedSoFar")}</Label>
                <Input
                  id="investment-invested"
                  inputMode="decimal"
                  value={invested}
                  placeholder={valueMinor !== null ? minorToInput(valueMinor, currency, locale) : ""}
                  aria-invalid={invested !== "" && investedMinor === null}
                  aria-describedby="investment-invested-help"
                  onChange={(e) => setInvested(e.target.value)}
                  className="tabular-nums"
                />
                <p id="investment-invested-help" className="text-sm text-muted-foreground">
                  {t("investedHelp")}
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-1.5 sm:max-w-[50%]">
              <Label htmlFor="investment-date">{t("asOf")}</Label>
              <Input
                id="investment-date"
                type="date"
                required
                max={today}
                value={day}
                onChange={(e) => setDay(e.target.value || today)}
              />
            </div>
          </>
        )}
        <ColorPicker
          legend={t("color")}
          name="investment-color"
          value={color}
          onChange={setColor}
          labels={(k) => tColors(k)}
        />
      </fieldset>
      <Button type="submit" disabled={pending || invalid} className="self-start">
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {investment ? tc("save") : t("create")}
      </Button>
    </form>
  );
}
