"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import type { ActionResult } from "@/lib/action-result";
import type { Explanation } from "../schemas";

/** "Explain with AI" for a finding computed by the app. The numbers stay in the card above it. */
export function ExplainButton({
  enabled,
  run,
  label,
}: {
  enabled: boolean;
  run: () => Promise<ActionResult<Explanation>>;
  label?: string;
}) {
  const t = useTranslations("ai");
  const errorMessage = useActionErrorMessage();
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState<Explanation | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!enabled) return null;
  if (text) {
    return (
      <div className="flex flex-col gap-1 rounded-md bg-surface-muted px-3 py-2 text-sm" aria-live="polite">
        <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
          <Sparkles className="size-3.5" aria-hidden />
          {t("writtenByAi")}
        </p>
        <p>{text.explanation}</p>
        <p className="font-medium">{text.nextStep}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="self-start"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const result = await run();
            if (result.ok) setText(result.data);
            else
              setError(
                result.error === "ai_failed" ? t("failed") : errorMessage(result.error, result.retryAfterSeconds),
              );
          } catch {
            setError(errorMessage("ai_unavailable"));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
        {label ?? t("explain")}
      </Button>
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
