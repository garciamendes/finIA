"use client";

import { Camera, Loader2, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { parseEntryText, readReceipt } from "../actions";
import type { EntryProposal, ReceiptProposal } from "../entry";
import { MAX_ENTRY_TEXT } from "../entry";

export type AssistResult =
  { kind: "text"; proposal: EntryProposal } | { kind: "receipt"; proposal: ReceiptProposal; file: Blob };

const MAX_SIDE = 1568;

/** Shrinks the photo and re-encodes it as JPEG (also turns iPhone HEIC into something the API reads). */
async function toJpeg(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ?? file;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** "Describe it" box and receipt camera button at the top of the quick entry sheet. */
export function EntryAssist({ onResult }: { onResult: (result: AssistResult) => void }) {
  const t = useTranslations("ai.entry");
  const errorMessage = useActionErrorMessage();
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<"text" | "receipt" | null>(null);

  async function submitText() {
    const value = text.trim();
    if (value.length < 2 || busy) return;
    setBusy("text");
    try {
      const result = await parseEntryText({ text: value });
      if (!result.ok) {
        toast.error(
          result.error === "ai_failed" ? t("notUnderstood") : errorMessage(result.error, result.retryAfterSeconds),
        );
        return;
      }
      onResult({ kind: "text", proposal: result.data });
    } catch {
      toast.error(errorMessage("ai_unavailable"));
    } finally {
      setBusy(null);
    }
  }

  async function submitPhoto(file: File) {
    setBusy("receipt");
    try {
      // PDFs (NF-e, e-mailed invoices, Pix proofs) go as they are; photos are shrunk to JPEG.
      const pdf = isPdf(file);
      const upload = pdf ? file : await toJpeg(file);
      const body = new FormData();
      body.set("file", upload, pdf ? "receipt.pdf" : "receipt.jpg");
      const result = await readReceipt(body);
      if (!result.ok) {
        toast.error(
          result.error === "ai_failed"
            ? t("receiptUnreadable")
            : result.error === "invalid_input"
              ? t("receiptInvalid")
              : errorMessage(result.error, result.retryAfterSeconds),
        );
        return;
      }
      onResult({ kind: "receipt", proposal: result.data, file: upload });
    } catch {
      toast.error(errorMessage("ai_unavailable"));
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  return (
    <div className="flex flex-col gap-1.5" data-testid="entry-assist">
      <label htmlFor={`${id}-text`} className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Sparkles className="size-3.5" aria-hidden />
        {t("label")}
      </label>
      <div className="flex gap-2">
        <Input
          id={`${id}-text`}
          value={text}
          maxLength={MAX_ENTRY_TEXT}
          placeholder={t("placeholder")}
          autoComplete="off"
          enterKeyHint="send"
          disabled={busy !== null}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submitText();
            }
          }}
        />
        <Button
          type="button"
          size="icon"
          variant="outline"
          onClick={() => void submitText()}
          disabled={busy !== null || text.trim().length < 2}
          aria-label={t("send")}
        >
          {busy === "text" ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
        </Button>
        <Button
          type="button"
          size="icon"
          variant="outline"
          onClick={() => fileInput.current?.click()}
          disabled={busy !== null}
          aria-label={t("receipt")}
        >
          {busy === "receipt" ? <Loader2 className="animate-spin" aria-hidden /> : <Camera aria-hidden />}
        </Button>
        <input
          ref={fileInput}
          type="file"
          // No `capture`: the phone offers camera, photo library (screenshots, WhatsApp photos) and files.
          accept="image/*,application/pdf,.pdf"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          data-testid="receipt-input"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void submitPhoto(file);
          }}
        />
      </div>
      {busy ? (
        <p className="text-xs text-muted-foreground" role="status">
          {busy === "receipt" ? t("readingReceipt") : t("thinking")}
        </p>
      ) : null}
    </div>
  );
}
