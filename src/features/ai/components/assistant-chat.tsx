"use client";

import { Loader2, SendHorizontal, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { cn } from "@/lib/utils";
import { askAssistant } from "../actions";
import { MAX_CHAT_TEXT, MAX_CHAT_TURNS, type ChatTurn } from "../schemas";

const SUGGESTIONS = ["topCategories", "lastMonth", "budgets", "goals"] as const;

/** Chat with your data. The conversation lives in the page only; nothing is stored. */
export function AssistantChat({ enabled }: { enabled: boolean }) {
  const t = useTranslations("ai.chat");
  const errorMessage = useActionErrorMessage();
  const id = useId();
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [turns, busy]);

  async function ask(question: string) {
    const value = question.trim().slice(0, MAX_CHAT_TEXT);
    if (!value || busy) return;
    const next: ChatTurn[] = [...turns, { role: "user" as const, text: value }].slice(-MAX_CHAT_TURNS);
    setTurns(next);
    setText("");
    setError(null);
    setBusy(true);
    try {
      const result = await askAssistant({ messages: next });
      if (result.ok) setTurns([...next, { role: "assistant", text: result.data.answer }]);
      else setError(result.error === "ai_failed" ? t("failed") : errorMessage(result.error, result.retryAfterSeconds));
    } catch {
      setError(errorMessage("ai_unavailable"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3" data-testid="assistant-chat">
      <div className="flex flex-col gap-3" role="log" aria-live="polite" aria-label={t("log")}>
        {turns.length === 0 ? (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">{t("intro")}</p>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <Button
                  key={s}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-auto min-h-9 max-w-full py-1.5 text-left whitespace-normal"
                  disabled={!enabled || busy}
                  onClick={() => void ask(t(`suggestions.${s}`))}
                >
                  {t(`suggestions.${s}`)}
                </Button>
              ))}
            </div>
          </div>
        ) : null}
        {turns.map((turn, i) => (
          <div
            key={i}
            className={cn(
              "max-w-[85%] rounded-card px-3 py-2 text-sm [overflow-wrap:anywhere] whitespace-pre-line",
              turn.role === "user" ? "self-end bg-primary text-primary-foreground" : "self-start bg-surface-muted",
            )}
          >
            <span className="sr-only">{turn.role === "user" ? t("you") : t("assistant")}: </span>
            {turn.text}
          </div>
        ))}
        {busy ? (
          <p className="flex items-center gap-2 self-start text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            {t("thinking")}
          </p>
        ) : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <div ref={end} />
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        <label htmlFor={`${id}-q`} className="sr-only">
          {t("label")}
        </label>
        <Input
          id={`${id}-q`}
          value={text}
          maxLength={MAX_CHAT_TEXT}
          placeholder={t("placeholder")}
          autoComplete="off"
          enterKeyHint="send"
          disabled={!enabled}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" size="icon" disabled={!enabled || busy || !text.trim()} aria-label={t("send")}>
          {busy ? <Loader2 className="animate-spin" aria-hidden /> : <SendHorizontal aria-hidden />}
        </Button>
      </form>
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {t("disclaimer")}
      </p>
    </div>
  );
}
