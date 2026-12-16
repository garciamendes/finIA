"use client";

import { Loader2, RefreshCw, Trash2 } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import type { ActionErrorCode } from "@/lib/action-result";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { deleteBankConnection, linkBankAccount, saveBankConnection, setBankAutoImport, syncBankNow } from "../actions";
import type { BankAccount } from "../rows";

export type BankConnectionView = {
  clientId: string;
  itemIds: string[];
  autoImport: boolean;
  lastSyncedAt: Date | null;
  lastError: string | null;
};

/** The member's Pluggy credentials, connection ids and the daily import switch. */
export function BankConnectionForm({
  householdId,
  connection,
}: {
  householdId: string;
  connection: BankConnectionView | null;
}) {
  const t = useTranslations("bank");
  const errorMessage = useActionErrorMessage();
  const router = useRouter();
  const ids = useId();
  const [clientId, setClientId] = useState(connection?.clientId ?? "");
  const [clientSecret, setClientSecret] = useState("");
  const [items, setItems] = useState(connection?.itemIds.join("\n") ?? "");
  const [autoImport, setAutoImport] = useState(connection?.autoImport ?? false);
  const [busy, setBusy] = useState<"save" | "delete" | "auto" | "sync" | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save");
    const itemIds = [...new Set(items.split(/[\s,;]+/).filter(Boolean))];
    const result = await saveBankConnection({ householdId, clientId, clientSecret, itemIds, autoImport }).catch(
      () => null,
    );
    setBusy(null);
    if (!result?.ok) {
      toast.error(
        errorMessage(result ? result.error : "unexpected", result?.ok === false ? result.retryAfterSeconds : 0),
      );
      return;
    }
    setClientSecret("");
    toast.success(t("saved"));
    router.refresh();
  }

  async function remove() {
    setBusy("delete");
    const result = await deleteBankConnection({ householdId }).catch(() => null);
    setBusy(null);
    if (!result?.ok) {
      toast.error(errorMessage(result ? result.error : "unexpected"));
      return;
    }
    setClientId("");
    setItems("");
    setAutoImport(false);
    toast.success(t("removed"));
    router.refresh();
  }

  async function syncNow() {
    setBusy("sync");
    const result = await syncBankNow({ householdId }).catch(() => null);
    setBusy(null);
    if (!result?.ok) {
      toast.error(
        errorMessage(result ? result.error : "unexpected", result?.ok === false ? result.retryAfterSeconds : 0),
      );
      return;
    }
    toast.success(t("synced"), {
      description: result.data.imported > 0 ? t("syncedImported", { count: result.data.imported }) : undefined,
    });
    router.refresh();
  }

  async function toggleAuto(value: boolean) {
    setAutoImport(value);
    if (!connection) return;
    setBusy("auto");
    const result = await setBankAutoImport({ householdId, autoImport: value }).catch(() => null);
    setBusy(null);
    if (!result?.ok) {
      setAutoImport(!value);
      toast.error(errorMessage(result ? result.error : "unexpected"));
      return;
    }
    toast.success(value ? t("autoOn") : t("autoOff"));
    router.refresh();
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={save} data-testid="bank-form">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-client`}>{t("clientId")}</Label>
        <Input
          id={`${ids}-client`}
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          required
          maxLength={200}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-secret`}>{t("clientSecret")}</Label>
        <Input
          id={`${ids}-secret`}
          type="password"
          value={clientSecret}
          onChange={(e) => setClientSecret(e.target.value)}
          autoComplete="off"
          required={!connection}
          maxLength={500}
          placeholder={connection ? t("secretSaved") : undefined}
          aria-describedby={`${ids}-secret-hint`}
        />
        <span id={`${ids}-secret-hint`} className="text-sm text-muted-foreground">
          {t("secretHint")}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${ids}-items`}>{t("itemIds")}</Label>
        <textarea
          id={`${ids}-items`}
          value={items}
          onChange={(e) => setItems(e.target.value)}
          rows={3}
          required
          spellCheck={false}
          aria-describedby={`${ids}-items-hint`}
          className={cn(
            "flex w-full min-w-0 rounded-md border bg-surface px-3 py-2 font-mono text-base outline-none placeholder:text-muted-foreground",
            "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
          )}
          placeholder="1a2b3c4d-…"
        />
        <span id={`${ids}-items-hint`} className="text-sm text-muted-foreground">
          {t("itemIdsHint")}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col">
          <Label htmlFor={`${ids}-auto`}>{t("autoImport")}</Label>
          <span id={`${ids}-auto-hint`} className="text-sm text-muted-foreground">
            {t("autoImportHint")}
          </span>
        </div>
        <Switch
          id={`${ids}-auto`}
          checked={autoImport}
          disabled={busy !== null}
          aria-describedby={`${ids}-auto-hint`}
          onCheckedChange={(v) => void toggleAuto(v)}
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy !== null}>
          {busy === "save" ? <Loader2 className="animate-spin" aria-hidden /> : null}
          {connection ? t("saveAndCheck") : t("connect")}
        </Button>
        {connection ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            onClick={() => void syncNow()}
            data-testid="bank-sync-now"
          >
            {busy === "sync" ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
            {t("syncNow")}
          </Button>
        ) : null}
        {connection ? (
          <Button type="button" variant="outline" disabled={busy !== null} onClick={() => void remove()}>
            <Trash2 aria-hidden />
            {t("disconnect")}
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** Each bank account at Pluggy, with the ByeMoney account it feeds. */
export function BankAccountLinks({
  householdId,
  bankAccounts,
  accounts,
  links,
  currency,
  error,
}: {
  householdId: string;
  bankAccounts: BankAccount[];
  accounts: { id: string; name: string; isCard: boolean }[];
  links: {
    providerAccountId: string;
    accountId: string;
    lastSyncedAt: Date | null;
    bankBalanceMinor: number | null;
    bankBalanceAt: Date | null;
  }[];
  currency: string;
  error: ActionErrorCode | null;
}) {
  const t = useTranslations("bank");
  const format = useFormatter();
  const locale = useLocale();
  const errorMessage = useActionErrorMessage();
  const router = useRouter();
  const ids = useId();
  const [busy, setBusy] = useState<string | null>(null);
  const linked = new Map(links.map((l) => [l.providerAccountId, l]));

  if (error) return <p className="text-sm text-destructive">{errorMessage(error)}</p>;
  if (bankAccounts.length === 0) return <p className="text-sm text-muted-foreground">{t("noBankAccounts")}</p>;

  async function link(bank: BankAccount, accountId: string) {
    setBusy(bank.id);
    const label = `${bank.name}${bank.number ? ` ${bank.number}` : ""}`.slice(0, 120);
    const result = await linkBankAccount({
      householdId,
      providerAccountId: bank.id,
      accountId: accountId || null,
      label,
    }).catch(() => null);
    setBusy(null);
    if (!result?.ok) {
      toast.error(errorMessage(result ? result.error : "unexpected"));
      return;
    }
    toast.success(accountId ? t("linked") : t("unlinked"));
    router.refresh();
  }

  return (
    <ul className="flex flex-col divide-y" data-testid="bank-accounts">
      {bankAccounts.map((bank) => {
        const current = linked.get(bank.id);
        const synced = latest(current?.bankBalanceAt ?? null, current?.lastSyncedAt ?? null);
        const options = [...accounts].sort(
          (a, b) => Number(b.isCard === (bank.kind === "card")) - Number(a.isCard === (bank.kind === "card")),
        );
        return (
          <li key={bank.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
            <div className="flex flex-1 flex-col">
              <Label htmlFor={`${ids}-${bank.id}`} className="flex flex-wrap items-center gap-2">
                {bank.name}
                <Badge variant="outline">{bank.kind === "card" ? t("kindCard") : t("kindBank")}</Badge>
              </Label>
              <span className="text-sm text-muted-foreground">
                {[
                  bank.number,
                  current && current.bankBalanceMinor !== null
                    ? bank.kind === "card"
                      ? t("cardUsed", { amount: formatMoney(-current.bankBalanceMinor, currency, locale) })
                      : t("bankBalance", { amount: formatMoney(current.bankBalanceMinor, currency, locale) })
                    : null,
                  current ? (synced ? t("lastSync", { when: format.relativeTime(synced) }) : t("neverSynced")) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
            <NativeSelect
              id={`${ids}-${bank.id}`}
              className="sm:w-56"
              value={current?.accountId ?? ""}
              disabled={busy !== null}
              onChange={(e) => void link(bank, e.target.value)}
            >
              <option value="">{t("dontImport")}</option>
              {options.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </NativeSelect>
          </li>
        );
      })}
    </ul>
  );
}

function latest(a: Date | null, b: Date | null): Date | null {
  if (!a || !b) return a ?? b;
  return a > b ? a : b;
}
