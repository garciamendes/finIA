import { Lightbulb } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { dayToDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { Action } from "../action-plan";

const MONEY_PARAMS = new Set(["amount", "target"]);

/** The action plan, highest priority first. */
export async function ActionList({
  actions,
  currency,
  locale,
}: {
  actions: Action[];
  currency: string;
  locale: string;
}) {
  const t = await getTranslations("insights");
  const format = await getFormatter();
  if (actions.length === 0) return <p className="text-sm text-muted-foreground">{t("noActions")}</p>;
  return (
    <ol className="flex flex-col gap-3">
      {actions.map((a, i) => {
        const params = Object.fromEntries(
          Object.entries(a.params).map(([k, v]) => {
            if (MONEY_PARAMS.has(k) && typeof v === "number") return [k, formatMoney(v, currency, locale)];
            if (k === "date" && typeof v === "string")
              return [k, format.dateTime(dayToDate(v), { month: "short", year: "numeric", timeZone: "UTC" })];
            return [k, v];
          }),
        );
        return (
          <li key={`${a.kind}-${i}`} className="flex gap-3" data-testid="action">
            <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-pill bg-primary/10 text-primary">
              <Lightbulb className="size-4" aria-hidden />
            </span>
            <span className="text-sm">{t(`actions.${a.kind}`, params)}</span>
          </li>
        );
      })}
    </ol>
  );
}
