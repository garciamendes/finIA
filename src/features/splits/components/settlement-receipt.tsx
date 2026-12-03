"use client";

import { Check, FileText, Loader2, Paperclip, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES } from "@/features/transactions/attachment-files";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { recordSettlement } from "../actions";

const ACCEPT = Object.keys(ATTACHMENT_TYPES).join(",");

/** Sends the proof of payment for a settlement; returns an error code or null. */
export async function uploadSettlementReceipt(settlementId: string, file: File): Promise<string | null> {
  if (file.size > MAX_ATTACHMENT_BYTES) return "file_too_large";
  const body = new FormData();
  body.set("file", file);
  try {
    const response = await fetch(`/api/settlements/${settlementId}/receipt`, { method: "POST", body });
    const result = (await response.json().catch(() => ({ ok: false, error: "unexpected" }))) as {
      ok: boolean;
      error?: string;
    };
    return result.ok ? null : (result.error ?? "unexpected");
  } catch {
    return "unexpected";
  }
}

/** Human message for an upload error code. */
export function useReceiptErrorMessage() {
  const t = useTranslations("splits");
  const errorMessage = useActionErrorMessage();
  return (code: string) => {
    if (code === "file_too_large") return t("receiptErrors.tooLarge");
    if (code === "file_type") return t("receiptErrors.type");
    if (code === "too_many_files") return t("receiptErrors.exists");
    return errorMessage(code as "unexpected");
  };
}

/** Optional file field: a pill that opens the camera roll / files, then shows the chosen name. */
export function ReceiptPicker({ file, onChange }: { file: File | null; onChange: (file: File | null) => void }) {
  const t = useTranslations("splits");
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium" id={`${id}-label`}>
        {t("receiptOptional")}
      </span>
      <div className="flex items-center gap-2">
        <label
          htmlFor={id}
          className={cn(
            "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-pill border border-dashed px-4 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring",
            file ? "border-solid bg-surface-muted" : "text-muted-foreground hover:bg-surface-muted",
          )}
        >
          {file ? <FileText className="size-4 shrink-0" aria-hidden /> : <Paperclip className="size-4" aria-hidden />}
          <span className="truncate">{file ? file.name : t("receiptAttach")}</span>
          <input
            ref={input}
            id={id}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            aria-labelledby={`${id}-label`}
            onChange={(e) => onChange(e.target.files?.[0] ?? null)}
          />
        </label>
        {file ? (
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={t("receiptRemove")}
            onClick={() => {
              onChange(null);
              if (input.current) input.current.value = "";
            }}
          >
            <X aria-hidden />
          </Button>
        ) : null}
      </div>
      <span className="text-xs text-muted-foreground">{t("receiptHelp")}</span>
    </div>
  );
}

/** "View proof" link (opens the file in a new tab). */
export function ReceiptLink({ settlementId }: { settlementId: string }) {
  const t = useTranslations("splits");
  return (
    <a
      href={`/api/settlements/${settlementId}/receipt`}
      target="_blank"
      rel="noopener"
      className="inline-flex min-h-8 items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline"
    >
      <FileText className="size-3.5" aria-hidden />
      {t("receiptView")}
    </a>
  );
}

/** Adds proof to a payment that has none yet. */
export function AttachReceipt({ settlementId }: { settlementId: string }) {
  const t = useTranslations("splits");
  const router = useRouter();
  const message = useReceiptErrorMessage();
  const [busy, setBusy] = useState(false);
  const id = useId();
  return (
    <label
      htmlFor={id}
      className="inline-flex min-h-8 cursor-pointer items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-ring"
    >
      {busy ? (
        <Loader2 className="size-3.5 animate-spin" aria-hidden />
      ) : (
        <Paperclip className="size-3.5" aria-hidden />
      )}
      {t("receiptAttach")}
      <input
        id={id}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        disabled={busy}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          setBusy(true);
          const error = await uploadSettlementReceipt(settlementId, file);
          setBusy(false);
          if (error) toast.error(message(error));
          else {
            toast.success(t("receiptAdded"));
            router.refresh();
          }
        }}
      />
    </label>
  );
}

/** "Mark as paid" on a registered debt: records the payment, optionally with proof. */
export function MarkDebtPaid({
  householdId,
  debt,
  sentence,
  today,
}: {
  householdId: string;
  debt: { id: string; fromUserId: string; toUserId: string; amountMinor: number; note: string | null };
  /** "Ana paid you R$ 50,00", built by the page. */
  sentence: string;
  today: string;
}) {
  const t = useTranslations("splits");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [session, setSession] = useState(0);
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setSession((s) => s + 1);
          setOpen(true);
        }}
      >
        <Check aria-hidden />
        {t("markPaid")}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent closeLabel={tc("close")} aria-describedby={undefined}>
          <SheetTitle>{t("markPaidTitle")}</SheetTitle>
          <MarkPaidForm
            key={session}
            householdId={householdId}
            debt={debt}
            sentence={sentence}
            today={today}
            onDone={() => setOpen(false)}
          />
        </SheetContent>
      </Sheet>
    </>
  );
}

function MarkPaidForm({
  householdId,
  debt,
  sentence,
  today,
  onDone,
}: {
  householdId: string;
  debt: { id: string; fromUserId: string; toUserId: string; amountMinor: number; note: string | null };
  sentence: string;
  today: string;
  onDone: () => void;
}) {
  const t = useTranslations("splits");
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const receiptError = useReceiptErrorMessage();
  const [date, setDate] = useState(today);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!date) return;
        setSaving(true);
        try {
          const id = crypto.randomUUID();
          const result = await recordSettlement({
            id,
            householdId,
            kind: "payment",
            fromUserId: debt.fromUserId,
            toUserId: debt.toUserId,
            amountMinor: debt.amountMinor,
            settledOn: date,
            settlesId: debt.id,
            note: debt.note,
          });
          if (!result.ok) {
            toast.error(errorMessage(result.error));
            return;
          }
          const uploadError = file ? await uploadSettlementReceipt(id, file) : null;
          if (uploadError) toast.error(t("receiptFailed", { reason: receiptError(uploadError) }));
          else toast.success(t("debtPaid"));
          onDone();
          router.refresh();
        } catch {
          toast.error(errorMessage("unexpected"));
        } finally {
          setSaving(false);
        }
      }}
    >
      <p className="rounded-card bg-surface-muted px-4 py-3 text-center text-base font-medium">{sentence}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="paid-date">{t("paidDate")}</Label>
        <Input id="paid-date" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <ReceiptPicker file={file} onChange={setFile} />
      <Button type="submit" size="lg" disabled={saving || !date}>
        {saving ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />}
        {t("confirmPaid")}
      </Button>
    </form>
  );
}
