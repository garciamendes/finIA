"use client";

import { Camera, Loader2, Mic, Sparkles, Square } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { parseEntryText, readReceipt } from "../actions";
import { useSpeech, type SpeechError } from "@/features/voice/use-speech";
import { stripWakeName } from "@/features/voice/wake";
import type { EntryCommand, ReceiptProposal } from "../entry";
import { MAX_ENTRY_TEXT } from "../entry";

export type AssistResult =
  { kind: "text"; proposal: EntryCommand } | { kind: "receipt"; proposal: ReceiptProposal; file: Blob };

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

/**
 * "Describe it" box, microphone and receipt camera button at the top of the
 * quick entry sheet. Speech goes through the browser's own recognition and is
 * then handled like typed text (ADR-058).
 */
export function EntryAssist({
  onResult,
  assistantName,
  initialText,
  autoListen = false,
  receipts = true,
}: {
  onResult: (result: AssistResult) => void;
  assistantName: string;
  /** Text from a deep link (`?text=`), sent right away. */
  initialText?: string;
  /** Opened with `?voice=1`: start listening right away. */
  autoListen?: boolean;
  /** Receipt reading needs AI; without it only text and voice are offered. */
  receipts?: boolean;
}) {
  const t = useTranslations("ai.entry");
  const locale = useLocale();
  const errorMessage = useActionErrorMessage();
  const id = useId();
  const fileInput = useRef<HTMLInputElement>(null);
  const textInput = useRef<HTMLInputElement>(null);
  /** Where the browser cannot listen (the app on an iPhone Home Screen), the keyboard's dictation does. */
  function dictateWithKeyboard() {
    textInput.current?.focus();
    toast.info(t("keyboardDictation"), { duration: 8_000 });
  }
  const [text, setText] = useState(initialText ?? "");
  const [busy, setBusy] = useState<"text" | "receipt" | null>(null);
  const speech = useSpeech({
    lang: locale === "pt-BR" ? "pt-BR" : "en-US",
    onFinal: (heard) => {
      setText(heard);
      void submitText(heard);
    },
    onError: (error: SpeechError) =>
      error === "unavailable"
        ? dictateWithKeyboard()
        : toast.error(
            error === "denied"
              ? t("micDenied", { name: assistantName })
              : error === "no_speech"
                ? t("noSpeech")
                : t("speechFailed"),
          ),
  });

  async function submitText(raw = text) {
    const value = stripWakeName(raw, assistantName).slice(0, MAX_ENTRY_TEXT);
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

  // Deep links: `?text=` is sent as typed, `?voice=1` starts the microphone (where the browser allows it).
  const launched = useRef(false);
  useEffect(() => {
    if (launched.current) return;
    launched.current = true;
    if (initialText) void submitText(initialText);
    else if (autoListen) {
      if (speech.supported) speech.start();
      else dictateWithKeyboard();
    }
    // Runs once, when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
        {receipts ? t("label") : t("labelNoReceipt")}
      </label>
      <div className="flex gap-2">
        <Input
          ref={textInput}
          id={`${id}-text`}
          value={speech.listening ? speech.interim : text}
          maxLength={MAX_ENTRY_TEXT * 2}
          placeholder={t("placeholder")}
          autoComplete="off"
          enterKeyHint="send"
          disabled={busy !== null}
          readOnly={speech.listening}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void submitText();
            }
          }}
        />
        {speech.listening || text.trim().length === 0 ? (
          <Button
            type="button"
            size="icon"
            variant={speech.listening ? "default" : "outline"}
            onClick={() =>
              speech.listening ? speech.stop() : speech.supported ? speech.start() : dictateWithKeyboard()
            }
            disabled={busy !== null}
            aria-label={speech.listening ? t("stopListening") : t("listen", { name: assistantName })}
            aria-pressed={speech.listening}
            data-testid="entry-mic"
          >
            {speech.listening ? <Square className="fill-current" aria-hidden /> : <Mic aria-hidden />}
          </Button>
        ) : (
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
        )}
        {receipts ? (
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
        ) : null}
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
      {busy || speech.listening ? (
        <p className="text-xs text-muted-foreground" role="status">
          {busy === "receipt" ? t("readingReceipt") : busy === "text" ? t("thinking") : t("listening")}
        </p>
      ) : null}
    </div>
  );
}
