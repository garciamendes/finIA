import { getTranslations } from "next-intl/server";
import { formatMoney } from "@/lib/money";
import type { Insights } from "../queries";

const MAX_ROWS = 5;

/**
 * Spending by category this month as a ranked list with bars (easier to compare
 * than a donut). The rest is folded into "Other".
 */
export async function CategoryBars({
  categories,
  currency,
  locale,
}: {
  categories: Insights["categories"];
  currency: string;
  locale: string;
}) {
  const t = await getTranslations("insights");
  if (categories.length === 0) return <p className="text-sm text-muted-foreground">{t("noSpending")}</p>;
  const top = categories.slice(0, MAX_ROWS);
  const rest = categories.slice(MAX_ROWS).reduce((s, c) => s + c.spentMinor, 0);
  const rows = rest > 0 ? [...top, { id: "other", name: t("other"), color: "slate" as const, spentMinor: rest }] : top;
  const total = categories.reduce((s, c) => s + c.spentMinor, 0);
  const max = Math.max(...rows.map((r) => r.spentMinor));
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.id} className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate">{r.name}</span>
            <span className="shrink-0 tabular-nums">
              {formatMoney(r.spentMinor, currency, locale)}
              <span className="text-muted-foreground"> · {Math.round((r.spentMinor * 100) / total)}%</span>
            </span>
          </div>
          <div className="h-1.5 rounded-pill bg-surface-muted" aria-hidden>
            <div className="h-full rounded-pill bg-primary" style={{ width: `${(r.spentMinor * 100) / max}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
