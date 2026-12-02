import { getFormatter, getTranslations } from "next-intl/server";
import type { UsageState } from "@/lib/ai/usage";

/** This month's model usage against the household cap. Server component. */
export async function UsageMeter({ usage }: { usage: UsageState }) {
  const t = await getTranslations("ai.usage");
  const format = await getFormatter();
  return (
    <div className="flex flex-col gap-1.5" data-testid="ai-usage">
      <div className="flex justify-between gap-3 text-sm">
        <span>{t("title")}</span>
        <span className="tabular-nums">{t("percent", { percent: usage.percent })}</span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-pill bg-surface-muted"
        role="meter"
        aria-label={t("title")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={usage.percent}
      >
        <div
          className={usage.exhausted ? "h-full bg-destructive" : "h-full bg-primary"}
          style={{ width: `${usage.percent}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {t("detail", { used: format.number(usage.usedTokens), cap: format.number(usage.capTokens) })}
      </p>
    </div>
  );
}
