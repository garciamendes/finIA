"use client";

import { Check, CircleDashed, Loader2, Paperclip, X } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { dayToDate } from "@/lib/dates";
import { formatMoney, minorToInput, parseAmount } from "@/lib/money";
import { confirmReceipt, deleteTransaction, setAwaitingReceipt } from "../actions";
import { ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } from "../attachment-files";
import { defaultReceivedOn, type ReceiptAccount as Account, type ExpectedIncome as Entry } from "../receipt";

/** "Did you receive it?" on the entry page of an income still waiting for confirmation (ADR-059). */
export function ReceiptStatus({
  entry,
  accounts,
  currency,
  today,
  canEdit,
  autoOpen = false,
}: {
  entry: Entry;
  accounts: Account[];
  currency: string;
  today: string;
  canEdit: boolean;
  /** Opened from the push notification: show the sheet right away. */
  autoOpen?: boolean;
}) {
  const t = useTranslations("transactions");
  const format = useFormatter();
  const day = (d: string) => format.dateTime(dayToDate(d), { dateStyle: "medium", timeZone: "UTC" });
  const due = entry.occurredOn <= today;
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="receipt-status">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-warning/15">
        <CircleDashed className="size-5" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 basis-48 flex-col">
        <span className="font-medium">{due ? t("receipt.question") : t("receipt.expected")}</span>
        <span className="text-sm text-muted-foreground">
          {t(due ? "receipt.dueHint" : "receipt.futureHint", { date: day(entry.occurredOn) })}
        </span>
      </span>
      {canEdit ? (
        <span className="flex w-full flex-col gap-2 sm:flex-row">
          <ConfirmReceiptButton
            entry={entry}
            accounts={accounts}
            currency={currency}
            today={today}
            autoOpen={autoOpen}
            className="flex-1"
          />
          <NotReceivedButton id={entry.id} />
        </span>
      ) : null}
    </div>
  );
}

/** "Won't receive it": removes the expected entry (it can be restored from the history). */
function NotReceivedButton({ id }: { id: string }) {
  const t = useTranslations("transactions");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      disabled={busy}
      onClick={async () => {
        if (!window.confirm(t("receipt.notComingConfirm"))) return;
        setBusy(true);
        const result = await deleteTransaction({ id }).catch(() => null);
        setBusy(false);
        if (!result?.ok) toast.error(errorMessage(result ? result.error : "unexpected"));
        else {
          toast.success(t("receipt.removed"));
          router.push("/transactions");
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />}
      {t("receipt.notComing")}
    </Button>
  );
}

/** "Yes, I received it": opens the sheet that asks when, where, how much and for the proof. */
export function ConfirmReceiptButton({
  entry,
  accounts,
  currency,
  today,
  short = false,
  autoOpen = false,
  className,
}: {
  entry: Entry;
  accounts: Account[];
  currency: string;
  today: string;
  /** "Received" (named for screen readers) instead of "Yes, I received it", for lists. */
  short?: boolean;
  autoOpen?: boolean;
  className?: string;
}) {
  const t = useTranslations("transactions");
  const tc = useTranslations("common");
  // Opened from the notification (?receive=1): ask right away.
  const [open, setOpen] = useState(autoOpen);
  const [session, setSession] = useState(0);
  return (
    <>
      <Button
        className={className}
        aria-label={short ? t("receipt.yesShortLabel", { name: entry.label ?? "" }) : undefined}
        onClick={() => {
          setSession((s) => s + 1);
          setOpen(true);
        }}
      >
        <Check aria-hidden />
        {short ? t("receipt.yesShort") : t("receipt.yes")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent closeLabel={tc("close")} aria-describedby={undefined}>
          <SheetTitle>{t("receipt.title")}</SheetTitle>
          {entry.label ? <p className="-mt-2 text-sm text-muted-foreground">{entry.label}</p> : null}
          <ConfirmReceiptForm
            key={session}
            entry={entry}
            accounts={accounts}
            currency={currency}
            today={today}
            onDone={() => setOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  );
}

function ConfirmReceiptForm({
  entry,
  accounts,
  currency,
  today,
  onDone,
}: {
  entry: Entry;
  accounts: Account[];
  currency: string;
  today: string;
  onDone: () => void;
}) {
  const t = useTranslations("transactions");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const fileInput = useRef<HTMLInputElement>(null);
  const [receivedOn, setReceivedOn] = useState(defaultReceivedOn(entry, today));
  const [amount, setAmount] = useState(minorToInput(entry.amountMinor, currency, locale));
  const [accountId, setAccountId] = useState(
    accounts.some((a) => a.id === entry.accountId) ? entry.accountId : (accounts[0]?.id ?? ""),
  );
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const amountMinor = parseAmount(amount, currency);
  const valid = Boolean(receivedOn && receivedOn <= today && accountId && amountMinor && amountMinor > 0);
  const differs = amountMinor !== null && amountMinor !== entry.amountMinor;

  async function uploadProof(proof: File): Promise<boolean> {
    if (proof.size > MAX_ATTACHMENT_BYTES) {
      toast.error(t("uploadErrors.file_too_large"));
      return false;
    }
    const body = new FormData();
    body.set("file", proof);
    const response = await fetch(`/api/transactions/${entry.id}/attachments`, { method: "POST", body }).catch(
      () => null,
    );
    const result = (await response?.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!result?.ok) {
      const code = result?.error;
      toast.error(
        code === "file_too_large" || code === "file_type" || code === "too_many_files"
          ? t(`uploadErrors.${code}`)
          : t("receipt.proofFailed"),
      );
      return false;
    }
    return true;
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || amountMinor === null) return;
        setSaving(true);
        try {
          const result = await confirmReceipt({ id: entry.id, receivedOn, accountId, amountMinor });
          if (!result.ok) {
            toast.error(errorMessage(result.error));
            return;
          }
          const proofOk = file ? await uploadProof(file) : true;
          if (proofOk)
            toast.success(file ? t("receipt.savedWithProof") : t("receipt.saved"), {
              action: {
                label: t("receipt.undo"),
                onClick: async () => {
                  const undo = await setAwaitingReceipt({ id: entry.id, awaiting: true }).catch(() => null);
                  if (undo?.ok) router.refresh();
                },
              },
            });
          onDone();
          router.refresh();
        } catch {
          toast.error(errorMessage("unexpected"));
        } finally {
          setSaving(false);
        }
      }}
    >
      {/* Stacked: a native date field is too wide to share a 360px row. */}
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="received-on">{t("receipt.date")}</Label>
          <Input
            id="received-on"
            type="date"
            required
            max={today}
            value={receivedOn}
            onChange={(e) => setReceivedOn(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="received-amount">{t("receipt.amount")}</Label>
          <Input
            id="received-amount"
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={amountMinor === null}
            className="tabular-nums"
          />
        </div>
      </div>
      {differs ? (
        <p className="-mt-2 text-sm text-muted-foreground">
          {t("receipt.amountDiffers", { amount: formatMoney(entry.amountMinor, currency, locale) })}
        </p>
      ) : null}
      {accounts.length > 1 ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="received-account">{t("receipt.account")}</Label>
          <NativeSelect id="received-account" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </NativeSelect>
        </div>
      ) : null}
      <div className="flex flex-col gap-2 rounded-card border border-dashed p-4">
        <span className="flex items-center gap-2 font-medium">
          <Paperclip className="size-4" aria-hidden />
          {t("receipt.proofTitle")}
        </span>
        <span className="text-sm text-muted-foreground">{t("receipt.proofHint")}</span>
        <input
          ref={fileInput}
          type="file"
          className="sr-only"
          accept={Object.keys(ATTACHMENT_TYPES).join(",")}
          aria-label={t("receipt.proofPick")}
          data-testid="receipt-proof-input"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        {file ? (
          <span className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate" data-testid="receipt-proof-name">
              {file.name}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setFile(null);
                if (fileInput.current) fileInput.current.value = "";
              }}
            >
              {t("receipt.proofRemove")}
            </Button>
          </span>
        ) : (
          <Button type="button" variant="outline" className="self-start" onClick={() => fileInput.current?.click()}>
            <Paperclip aria-hidden />
            {t("receipt.proofPick")}
          </Button>
        )}
      </div>
      <Button type="submit" size="lg" disabled={saving || !valid}>
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
        {t("receipt.confirm")}
      </Button>
    </form>
  );
}

/**
 * On an income that already counts: "Not received yet" puts it back to waiting
 * (ADR-059), for income typed in or posted as received that did not arrive.
 */
export function ReceivedStatus({ id }: { id: string }) {
  const t = useTranslations("transactions");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="received-status">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-income/10 text-income">
        <Check className="size-5" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 basis-40 flex-col">
        <span className="font-medium">{t("receipt.received")}</span>
        <span className="text-sm text-muted-foreground">{t("receipt.receivedHint")}</span>
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const result = await setAwaitingReceipt({ id, awaiting: true }).catch(() => null);
          setBusy(false);
          if (!result?.ok) toast.error(errorMessage(result ? result.error : "unexpected"));
          else {
            toast.success(t("receipt.markedWaiting"));
            router.refresh();
          }
        }}
      >
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <CircleDashed aria-hidden />}
        {t("receipt.notYet")}
      </Button>
    </div>
  );
}
