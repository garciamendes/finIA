"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { usePathname, useRouter } from "@/i18n/navigation";
import { dayToDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { writeMonthlySummary } from "../actions";
import type { SummaryText } from "../schemas";
import type { MonthFacts } from "../summary";

/** Monthly summary: the facts (always shown) and an optional narrative written by AI from them. */
export function SummaryCard({
  facts,
  months,
  currency,
  ai,
}: {
  facts: MonthFacts;
  months: string[];
  currency: string;
  ai: boolean;
}) {
  const t = useTranslations("ai.summary");
  const ta = useTranslations("ai");
  const locale = useLocale();
  const format = useFormatter();
  const router = useRouter();
  const pathname = usePathname();
  const errorMessage = useActionErrorMessage();
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState<{ month: string; summary: SummaryText } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const monthLabel = (m: string) => format.dateTime(dayToDate(m), { month: "long", year: "numeric", timeZone: "UTC" });
  const narrative = text?.month === facts.month ? text.summary : null;

  async function write() {
    setBusy(true);
    setError(null);
    try {
      const result = await writeMonthlySummary({ month: facts.month.slice(0, 7) });
      if (result.ok) setText({ month: facts.month, summary: result.data });
      else setError(result.error === "ai_failed" ? ta("failed") : errorMessage(result.error, result.retryAfterSeconds));
    } catch {
      setError(errorMessage("ai_unavailable"));
    } finally {
      setBusy(false);
    }
  }

  const empty = facts.incomeMinor === 0 && facts.expenseMinor === 0;

  return (
    <div className="flex flex-col gap-4" data-testid="monthly-summary">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-month`} className="sr-only">
          {t("month")}
        </label>
        <NativeSelect
          id={`${id}-month`}
          value={facts.month.slice(0, 7)}
          className="max-w-56"
          onChange={(e) => router.replace(`${pathname}?month=${e.target.value}`, { scroll: false })}
        >
          {months.map((m) => (
            <option key={m} value={m.slice(0, 7)}>
              {monthLabel(m)}
            </option>
          ))}
        </NativeSelect>
      </div>

      {empty ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <>
          <ul className="flex flex-col gap-1 text-sm">
            {facts.partial ? <li className="text-muted-foreground">{t("partial")}</li> : null}
            <li>{t("totals", { income: money(facts.incomeMinor), spending: money(facts.expenseMinor) })}</li>
            <li>
              {facts.netMinor >= 0
                ? t("saved", { amount: money(facts.netMinor), rate: facts.savingsRate ?? 0 })
                : t("deficit", { amount: money(-facts.netMinor) })}
            </li>
            {facts.expenseChangePercent !== null ? (
              <li>
                {facts.expenseChangePercent >= 0
                  ? t("spendingUp", { percent: facts.expenseChangePercent, previous: money(facts.prevExpenseMinor) })
                  : t("spendingDown", {
                      percent: -facts.expenseChangePercent,
                      previous: money(facts.prevExpenseMinor),
                    })}
              </li>
            ) : null}
            {facts.increases.map((c) => (
              <li key={`up-${c.name}`}>
                {t("categoryUp", { category: c.name, amount: money(c.deltaMinor), total: money(c.thisMinor) })}
              </li>
            ))}
            {facts.decreases.map((c) => (
              <li key={`down-${c.name}`}>
                {t("categoryDown", { category: c.name, amount: money(-c.deltaMinor), total: money(c.thisMinor) })}
              </li>
            ))}
            {facts.overBudget.map((b) => (
              <li key={`over-${b.name}`}>{t("overBudget", { category: b.name, amount: money(b.overMinor) })}</li>
            ))}
          </ul>

          {narrative ? (
            <div className="flex flex-col gap-2 rounded-md bg-surface-muted px-3 py-3 text-sm" aria-live="polite">
              <p className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                <Sparkles className="size-3.5" aria-hidden />
                {ta("writtenByAi")}
              </p>
              <p className="font-medium">{narrative.headline}</p>
              {narrative.paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          ) : ai ? (
            <Button type="button" variant="outline" size="sm" className="self-start" disabled={busy} onClick={write}>
              {busy ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
              {t("write")}
            </Button>
          ) : null}
          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
