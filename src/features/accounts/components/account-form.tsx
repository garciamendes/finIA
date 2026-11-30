"use client";

import { Archive, ArchiveRestore, Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ColorPicker } from "@/components/ui/color-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { ACCOUNT_TYPES, type COLOR_KEYS } from "@/db/schema";
import { useRouter } from "@/i18n/navigation";
import { minorToInput, parseAmount } from "@/lib/money";
import { createAccount, setAccountArchived, updateAccount } from "../actions";
import type { AccountSummary } from "../queries";

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

/** Signed amount input: a leading "-" is allowed (e.g. an overdraft or card debt). */
function parseSigned(text: string, currency: string): number | null {
  const negative = text.trim().startsWith("-");
  const value = parseAmount(text.replace("-", ""), currency);
  return value === null ? (text.trim() === "" ? 0 : null) : negative ? -value : value;
}

export function AccountForm({
  householdId,
  account,
  currency,
  ownershipOptions,
}: {
  householdId: string;
  account?: AccountSummary;
  currency: string;
  /** Which ownerships the user may create (from the capability map). */
  ownershipOptions: Array<"shared" | "personal">;
}) {
  const t = useTranslations("accounts");
  const tc = useTranslations("common");
  const tColors = useTranslations("colors");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [pending, setPending] = useState(false);
  const [name, setName] = useState(account?.name ?? "");
  const [type, setType] = useState<AccountSummary["type"]>(account?.type ?? "checking");
  const [ownership, setOwnership] = useState<"shared" | "personal">(
    account?.ownership ?? ownershipOptions[0] ?? "personal",
  );
  const [initial, setInitial] = useState(
    account && account.initialBalanceMinor !== 0 ? minorToInput(account.initialBalanceMinor, currency, locale) : "",
  );
  const [color, setColor] = useState<(typeof COLOR_KEYS)[number]>(account?.color ?? "indigo");
  const [closingDay, setClosingDay] = useState(account?.creditCard?.closingDay ?? 1);
  const [dueDay, setDueDay] = useState(account?.creditCard?.dueDay ?? 10);
  const [limit, setLimit] = useState(
    account?.creditCard?.limitMinor != null ? minorToInput(account.creditCard.limitMinor, currency, locale) : "",
  );
  const initialMinor = parseSigned(initial, currency);
  const limitMinor = limit.trim() ? parseAmount(limit, currency) : null;
  const invalid = !name.trim() || initialMinor === null || (limit.trim() !== "" && limitMinor === null);

  async function submit() {
    if (invalid) return;
    setPending(true);
    const fields = {
      name,
      initialBalanceMinor: initialMinor,
      color,
      creditCard: type === "credit_card" ? { closingDay, dueDay, limitMinor } : null,
    };
    try {
      const result = account
        ? await updateAccount({ accountId: account.id, ...fields })
        : await createAccount({ householdId, type, ownership, ...fields });
      if (!result.ok) {
        toast.error(errorMessage(result.error));
        return;
      }
      toast.success(account ? t("saved") : t("created"));
      router.push("/accounts");
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  async function toggleArchive() {
    if (!account) return;
    setPending(true);
    const result = await setAccountArchived({ accountId: account.id, archived: !account.archived });
    setPending(false);
    if (!result.ok) {
      toast.error(errorMessage(result.error));
      return;
    }
    toast.success(account.archived ? t("unarchived") : t("archived"));
    router.refresh();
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
          <Label htmlFor="account-name">{t("name")}</Label>
          <Input id="account-name" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="account-type">{t("type")}</Label>
            <NativeSelect
              id="account-type"
              value={type}
              disabled={!!account}
              onChange={(e) => setType(e.target.value as AccountSummary["type"])}
            >
              {ACCOUNT_TYPES.map((v) => (
                <option key={v} value={v}>
                  {t(`types.${v}`)}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="account-ownership">{t("ownership")}</Label>
            <NativeSelect
              id="account-ownership"
              value={ownership}
              disabled={!!account || ownershipOptions.length < 2}
              onChange={(e) => setOwnership(e.target.value as "shared" | "personal")}
              aria-describedby="account-ownership-help"
            >
              {(account ? [account.ownership] : ownershipOptions).map((v) => (
                <option key={v} value={v}>
                  {t(`ownerships.${v}`)}
                </option>
              ))}
            </NativeSelect>
            <p id="account-ownership-help" className="text-sm text-muted-foreground">
              {t(`ownershipHelp.${ownership}`)}
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="account-initial">{t("initialBalance")}</Label>
          <Input
            id="account-initial"
            inputMode="decimal"
            value={initial}
            placeholder={minorToInput(0, currency, locale)}
            onChange={(e) => setInitial(e.target.value)}
            aria-invalid={initialMinor === null}
            aria-describedby="account-initial-help"
            className="tabular-nums"
          />
          <p id="account-initial-help" className="text-sm text-muted-foreground">
            {t("initialBalanceHelp")}
          </p>
        </div>
        {type === "credit_card" ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="card-closing">{t("closingDay")}</Label>
              <NativeSelect
                id="card-closing"
                value={closingDay}
                onChange={(e) => setClosingDay(Number(e.target.value))}
              >
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="card-due">{t("dueDay")}</Label>
              <NativeSelect id="card-due" value={dueDay} onChange={(e) => setDueDay(Number(e.target.value))}>
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="col-span-2 flex flex-col gap-1.5 sm:col-span-1">
              <Label htmlFor="card-limit">{t("limit")}</Label>
              <Input
                id="card-limit"
                inputMode="decimal"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
                aria-invalid={limit.trim() !== "" && limitMinor === null}
                className="tabular-nums"
              />
            </div>
          </div>
        ) : null}
        <ColorPicker
          legend={t("color")}
          name="account-color"
          value={color}
          onChange={setColor}
          labels={(k) => tColors(k)}
        />
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending || invalid}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {account ? tc("save") : t("create")}
        </Button>
        {account ? (
          <Button type="button" variant="ghost" onClick={toggleArchive} disabled={pending}>
            {account.archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
            {account.archived ? t("unarchive") : t("archive")}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
