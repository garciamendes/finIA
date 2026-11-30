"use client";

import { FileText, Loader2, Paperclip, Trash2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { useRouter } from "@/i18n/navigation";
import { deleteAttachment } from "../actions";
import { ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_TRANSACTION } from "../attachment-files";
import type { TransactionDetail } from "../queries";

const UPLOAD_ERRORS = ["file_too_large", "file_type", "too_many_files"] as const;

export function AttachmentList({
  transactionId,
  attachments,
  canEdit,
}: {
  transactionId: string;
  attachments: TransactionDetail["attachments"];
  canEdit: boolean;
}) {
  const t = useTranslations("transactions");
  const format = useFormatter();
  const router = useRouter();
  const errorMessage = useActionErrorMessage();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    if (file.size > MAX_ATTACHMENT_BYTES) {
      toast.error(t("uploadErrors.file_too_large"));
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch(`/api/transactions/${transactionId}/attachments`, { method: "POST", body });
      const result = (await response.json().catch(() => ({ ok: false, error: "unexpected" }))) as {
        ok: boolean;
        error?: string;
      };
      if (!result.ok) {
        const code = result.error ?? "unexpected";
        toast.error(
          (UPLOAD_ERRORS as readonly string[]).includes(code)
            ? t(`uploadErrors.${code as (typeof UPLOAD_ERRORS)[number]}`)
            : errorMessage(code as "unexpected"),
        );
        return;
      }
      toast.success(t("attachmentAdded"));
      router.refresh();
    } catch {
      toast.error(errorMessage("unexpected"));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove(id: string) {
    if (!window.confirm(t("attachmentDeleteConfirm"))) return;
    setBusy(true);
    const result = await deleteAttachment({ id }).catch(() => null);
    setBusy(false);
    if (!result?.ok) {
      toast.error(errorMessage(result ? result.error : "unexpected"));
      return;
    }
    toast.success(t("attachmentDeleted"));
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-3">
      {attachments.length === 0 ? <p className="text-sm text-muted-foreground">{t("noAttachments")}</p> : null}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {attachments.map((a) => (
          <li key={a.id} className="flex flex-col overflow-hidden rounded-card border" data-testid="attachment">
            <a
              href={`/api/attachments/${a.id}`}
              target="_blank"
              rel="noopener"
              className="block aspect-[4/3] bg-surface-muted"
            >
              {a.mimeType.startsWith("image/") && a.mimeType !== "image/heic" && a.mimeType !== "image/heif" ? (
                // eslint-disable-next-line @next/next/no-img-element -- private, auth-checked route; no optimizer
                <img
                  src={`/api/attachments/${a.id}`}
                  alt={a.fileName}
                  className="size-full object-cover"
                  loading="lazy"
                />
              ) : (
                <span className="flex size-full items-center justify-center text-muted-foreground">
                  <FileText className="size-10" aria-hidden />
                </span>
              )}
            </a>
            <div className="flex items-center gap-1 p-2">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{a.fileName}</span>
                <span className="text-xs text-muted-foreground">
                  {format.number(a.sizeBytes / 1024, { maximumFractionDigits: 0 })} KB
                </span>
              </span>
              {canEdit ? (
                <Button
                  size="icon"
                  variant="ghost"
                  className="text-destructive"
                  disabled={busy}
                  aria-label={t("attachmentDelete", { name: a.fileName })}
                  onClick={() => remove(a.id)}
                >
                  <Trash2 aria-hidden />
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {canEdit && attachments.length < MAX_ATTACHMENTS_PER_TRANSACTION ? (
        <>
          <input
            ref={input}
            type="file"
            className="sr-only"
            id="attachment-input"
            accept={Object.keys(ATTACHMENT_TYPES).join(",")}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <Button asChild variant="outline" className="self-start" aria-disabled={busy}>
            <label htmlFor="attachment-input" className={busy ? "pointer-events-none opacity-60" : "cursor-pointer"}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Paperclip aria-hidden />}
              {t("addAttachment")}
            </label>
          </Button>
          <p className="text-xs text-muted-foreground">{t("attachmentHelp")}</p>
        </>
      ) : null}
    </div>
  );
}
