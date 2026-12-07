"use client";

import { Check, CircleDashed, Loader2, Paperclip, Undo2, Wallet } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useRef, useState, type ReactNode } from "react";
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
import { cn } from "@/lib/utils";
import { markTransactionPaid, setAwaitingReceipt, unmarkTransactionPaid } from "../actions";
import { ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } from "../attachment-files";
import { balanceAfter, type PayAccount as Account, type PayableEntry as Entry } from "../paid";

/** "Paid" status of an expense, with "Mark as paid" and its "deduct from the wallet?" question. */
export function PaymentStatus({
  entry,
  accounts,
  currency,
  today,
  canEdit,
  amountEditable = true,
  autoOpen = false,
}: {
  entry: Entry;
  /** Accounts a bill can be paid from (no credit cards), with today's balance. */
  accounts: Account[];
  currency: string;
  today: string;
  canEdit: boolean;
  /** False for running tabs, whose amount is the sum of their purchases. */
  amountEditable?: boolean;
  /** Opened from the "Did you pay it?" notification: show the sheet right away. */
  autoOpen?: boolean;
}) {
  const t = useTranslations("transactions");
  const format = useFormatter();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [busy, setBusy] = useState(false);
  const day = (d: string) => format.dateTime(dayToDate(d), { dateStyle: "medium", timeZone: "UTC" });
  const accountName = accounts.find((a) => a.id === entry.accountId)?.name ?? "";

  if (entry.paidOn) {
    return (
      <div className="flex flex-wrap items-center gap-3" data-testid="payment-status">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-income/10 text-income">
          <Check className="size-5" aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 basis-48 flex-col">
          <span className="font-medium">{t("paid.paidOn", { date: day(entry.paidOn) })}</span>
          <span className="text-sm text-muted-foreground">
            {entry.affectsBalance ? t("paid.deductedFrom", { account: accountName }) : t("paid.outsideWallet")}
          </span>
        </span>
        {canEdit ? (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const result = await unmarkTransactionPaid({ id: entry.id }).catch(() => null);
              setBusy(false);
              if (!result?.ok) toast.error(errorMessage(result ? result.error : "unexpected"));
              else {
                toast.success(t("paid.undone"));
                router.refresh();
              }
            }}
          >
            {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Undo2 aria-hidden />}
            {t("paid.undo")}
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3" data-testid="payment-status">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-pill bg-warning/15">
        <CircleDashed className="size-5" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 basis-48 flex-col">
        <span className="font-medium">
          {entry.awaitingReceipt && entry.occurredOn <= today ? t("paid.question") : t("paid.notYet")}
        </span>
        <span className="text-sm text-muted-foreground">
          {entry.awaitingReceipt
            ? t(entry.occurredOn > today ? "paid.waitingFuture" : "paid.waitingDue", { date: day(entry.occurredOn) })
            : entry.occurredOn > today
              ? t("paid.dueOn", { date: day(entry.occurredOn) })
              : t("paid.notYetHint")}
        </span>
      </span>
      {canEdit ? (
        <span className="flex w-full flex-col gap-2">
          <MarkPaidButton
            entry={entry}
            accounts={accounts}
            currency={currency}
            today={today}
            amountEditable={amountEditable}
            autoOpen={autoOpen}
            className="w-full"
          />
          {entry.awaitingReceipt ? null : <NotPaidYetButton id={entry.id} />}
        </span>
      ) : null}
    </div>
  );
}

/** "Not paid yet" on a bill that already counts: it leaves the balance until paid (ADR-061). */
function NotPaidYetButton({ id }: { id: string }) {
  const t = useTranslations("transactions");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      className="self-center"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const result = await setAwaitingReceipt({ id, awaiting: true }).catch(() => null);
        setBusy(false);
        if (!result?.ok) toast.error(errorMessage(result ? result.error : "unexpected"));
        else {
          toast.success(t("paid.markedWaiting"));
          router.refresh();
        }
      }}
    >
      {busy ? <Loader2 className="animate-spin" aria-hidden /> : <CircleDashed aria-hidden />}
      {t("paid.notPaidYet")}
    </Button>
  );
}

/** "Mark as paid" button that opens the "deduct from the wallet?" sheet. */
export function MarkPaidButton({
  entry,
  accounts,
  currency,
  today,
  compact = false,
  short = false,
  amountEditable = true,
  autoOpen = false,
  className,
}: {
  entry: Entry;
  accounts: Account[];
  currency: string;
  today: string;
  /** Small "Pay" pill for lists. */
  compact?: boolean;
  /** "Paid" (named for screen readers), full size, for the "Did you pay it?" card. */
  short?: boolean;
  amountEditable?: boolean;
  autoOpen?: boolean;
  className?: string;
}) {
  const t = useTranslations("transactions");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(autoOpen);
  const [session, setSession] = useState(0);
  return (
    <>
      <Button
        className={cn(compact && "gap-1 px-3 text-xs [&_svg]:size-3.5", className)}
        size={compact ? "sm" : "default"}
        variant={compact ? "outline" : "default"}
        aria-label={compact || short ? t("paid.markShortLabel", { name: entry.label ?? "" }) : undefined}
        onClick={() => {
          setSession((s) => s + 1);
          setOpen(true);
        }}
      >
        <Check aria-hidden />
        {compact ? t("paid.markShort") : short ? t("paid.yesShort") : t("paid.mark")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent closeLabel={tc("close")} aria-describedby={undefined}>
          <SheetTitle>{t("paid.title")}</SheetTitle>
          {entry.label ? <p className="-mt-2 text-sm text-muted-foreground">{entry.label}</p> : null}
          <MarkPaidForm
            key={session}
            entry={entry}
            accounts={accounts}
            currency={currency}
            today={today}
            amountEditable={amountEditable}
            onDone={() => setOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  );
}

function MarkPaidForm({
  entry,
  accounts,
  currency,
  today,
  amountEditable,
  onDone,
}: {
  entry: Entry;
  accounts: Account[];
  currency: string;
  today: string;
  amountEditable: boolean;
  onDone: () => void;
}) {
  const t = useTranslations("transactions");
  const locale = useLocale();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const [paidOn, setPaidOn] = useState(today);
  const [deduct, setDeduct] = useState(true);
  const [accountId, setAccountId] = useState(
    accounts.some((a) => a.id === entry.accountId) ? entry.accountId : (accounts[0]?.id ?? ""),
  );
  const [saving, setSaving] = useState(false);
  const [amount, setAmount] = useState(minorToInput(entry.amountMinor, currency, locale));
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const amountMinor = amountEditable ? parseAmount(amount, currency) : entry.amountMinor;
  const paidEntry = amountMinor ? { ...entry, amountMinor } : entry;
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  const chosen = accounts.find((a) => a.id === accountId);
  const current = accounts.find((a) => a.id === entry.accountId);
  const canDeduct = accounts.length > 0;

  const preview = (account: Account | undefined, target: string | null) => {
    if (!account) return null;
    const before = account.balanceMinor;
    const after = balanceAfter(paidEntry, account, today, target, paidOn || today);
    return (
      <span className="flex flex-wrap items-baseline gap-x-1 text-sm tabular-nums">
        <span className="text-muted-foreground">{t("paid.balanceOf", { account: account.name })}</span>
        {before === after ? (
          <span className="font-medium">{t("paid.unchanged", { amount: fmt(before) })}</span>
        ) : (
          <span className="font-medium">
            {fmt(before)} → <span className={cn(after < 0 && "text-expense")}>{fmt(after)}</span>
          </span>
        )}
      </span>
    );
  };

  const option = (value: boolean, title: string, hint: string, extra: ReactNode) => (
    <label
      className={cn(
        "flex cursor-pointer flex-col gap-2 rounded-card border p-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
        deduct === value ? "border-primary bg-primary/5" : "hover:bg-surface-muted",
      )}
    >
      <span className="flex items-start gap-3">
        <input
          type="radio"
          name="paid-deduct"
          className="mt-1 size-4 accent-[var(--primary)]"
          checked={deduct === value}
          disabled={value && !canDeduct}
          onChange={() => setDeduct(value)}
        />
        <span className="flex flex-col gap-0.5">
          <span className="font-medium">{title}</span>
          <span className="text-sm text-muted-foreground">{hint}</span>
        </span>
      </span>
      {deduct === value ? <span className="pl-7">{extra}</span> : null}
    </label>
  );

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!paidOn || (deduct && !accountId) || !amountMinor) return;
        setSaving(true);
        try {
          const result = await markTransactionPaid({
            id: entry.id,
            paidOn,
            deduct,
            accountId: deduct ? accountId : null,
            amountMinor: amountEditable ? amountMinor : null,
          });
          if (!result.ok) toast.error(errorMessage(result.error));
          else {
            const proofOk = file ? await uploadProof(entry.id, file) : true;
            if (proofOk) toast.success(file ? t("paid.savedWithProof") : t("paid.saved"));
            else toast.error(t("paid.proofFailed"));
            onDone();
            router.refresh();
          }
        } catch {
          toast.error(errorMessage("unexpected"));
        } finally {
          setSaving(false);
        }
      }}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="paid-on">{t("paid.date")}</Label>
        <Input id="paid-on" type="date" required value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
      </div>
      {amountEditable ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="paid-amount">{t("paid.amount")}</Label>
          <Input
            id="paid-amount"
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={amountMinor === null}
            className="tabular-nums"
          />
          {amountMinor !== null && amountMinor !== entry.amountMinor ? (
            <span className="text-sm text-muted-foreground">
              {t("paid.amountDiffers", { amount: fmt(entry.amountMinor) })}
            </span>
          ) : null}
        </div>
      ) : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 flex items-center gap-2 font-medium">
          <Wallet className="size-4" aria-hidden />
          {t("paid.deductQuestion", { amount: fmt(amountMinor ?? entry.amountMinor) })}
        </legend>
        {option(
          true,
          t("paid.deduct"),
          t("paid.deductHint"),
          <span className="flex flex-col gap-2">
            {accounts.length > 1 ? (
              <NativeSelect
                aria-label={t("paid.fromAccount")}
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </NativeSelect>
            ) : null}
            {preview(chosen, accountId)}
          </span>,
        )}
        {option(false, t("paid.keep"), t("paid.keepHint"), preview(current, null))}
      </fieldset>
      <div className="flex flex-col gap-2 rounded-card border border-dashed p-4">
        <span className="flex items-center gap-2 font-medium">
          <Paperclip className="size-4" aria-hidden />
          {t("paid.proofTitle")}
        </span>
        <span className="text-sm text-muted-foreground">{t("paid.proofHint")}</span>
        <input
          ref={fileInput}
          type="file"
          className="sr-only"
          accept={Object.keys(ATTACHMENT_TYPES).join(",")}
          aria-label={t("receipt.proofPick")}
          data-testid="paid-proof-input"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        {file ? (
          <span className="flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1 truncate" data-testid="paid-proof-name">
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
      <Button type="submit" size="lg" disabled={saving || !paidOn || (deduct && !accountId) || !amountMinor}>
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
        {t("paid.confirm")}
      </Button>
    </form>
  );
}

/** Uploads the proof as an entry attachment (same route as the entry page). */
async function uploadProof(id: string, proof: File): Promise<boolean> {
  if (proof.size > MAX_ATTACHMENT_BYTES) return false;
  const body = new FormData();
  body.set("file", proof);
  const response = await fetch(`/api/transactions/${id}/attachments`, { method: "POST", body }).catch(() => null);
  const result = (await response?.json().catch(() => null)) as { ok?: boolean } | null;
  return Boolean(result?.ok);
}
