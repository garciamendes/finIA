import { getTranslations } from "next-intl/server";
import { formatMoney } from "@/lib/money";
import type { HealthScore, ScoreComponent } from "../score";

/** One row per component: what was measured, its 0–100 score and its weight. */
export async function ScoreBreakdown({
  score,
  currency,
  locale,
}: {
  score: HealthScore;
  currency: string;
  locale: string;
}) {
  const t = await getTranslations("insights");
  const pct = (v: number) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(v);
  const measured = (c: ScoreComponent) => {
    if (c.value === null) return t("noData");
    switch (c.key) {
      case "emergencyFund":
        return t("measured.emergencyFund", { months: Math.round(c.value * 10) / 10 });
      case "budgetAdherence":
        return t("measured.budgetAdherence", { percent: pct(c.value) });
      default:
        return t(`measured.${c.key}`, { percent: pct(c.value) });
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col gap-4">
        {score.components.map((c) => (
          <li key={c.key} className="flex flex-col gap-1.5" data-testid="score-component">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium">{t(`components.${c.key}`)}</span>
              <span className="text-sm tabular-nums">
                {c.score === null ? "—" : `${c.score}/100`}
                <span className="text-muted-foreground"> · {t("weight", { weight: c.weight })}</span>
              </span>
            </div>
            <div
              className="h-1.5 overflow-hidden rounded-pill bg-surface-muted"
              role="meter"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={c.score ?? 0}
              aria-label={t(`components.${c.key}`)}
            >
              <div className="h-full rounded-pill bg-primary" style={{ width: `${c.score ?? 0}%` }} />
            </div>
            <span className="text-xs text-muted-foreground">
              {measured(c)} · {t(`explain.${c.key}`)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        {t("monthlyBasis", {
          income: formatMoney(score.monthlyIncomeMinor, currency, locale),
          expense: formatMoney(score.monthlyExpenseMinor, currency, locale),
        })}
      </p>
    </div>
  );
}
