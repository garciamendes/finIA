"use client";

import { Copy, Repeat, TrendingUp } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { dayToDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { explainAnomaly } from "../actions";
import type { Anomaly } from "../anomalies";
import { ExplainButton } from "./explain-button";

const ICONS = { duplicate: Copy, subscription: Repeat, spike: TrendingUp } as const;

/** Findings computed by the app (statistics); AI only explains them on request. */
export function AnomalyList({ anomalies, currency, ai }: { anomalies: Anomaly[]; currency: string; ai: boolean }) {
  const t = useTranslations("ai.anomalies");
  const locale = useLocale();
  const format = useFormatter();
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const day = (d: string) => format.dateTime(dayToDate(d), { dateStyle: "medium", timeZone: "UTC" });
  const month = (m: string) => format.dateTime(dayToDate(m), { month: "long", timeZone: "UTC" });

  if (anomalies.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="anomalies-empty">
        {t("none")}
      </p>
    );
  }
  return (
    <ul className="flex flex-col divide-y" data-testid="anomalies">
      {anomalies.map((a) => {
        const Icon = ICONS[a.kind];
        return (
          <li key={a.key} className="flex gap-3 py-3">
            <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="font-medium">{t(`${a.kind}.title`)}</p>
              <p className="text-sm text-muted-foreground">
                {a.kind === "duplicate"
                  ? t("duplicate.body", {
                      description: a.description,
                      amount: money(a.amountMinor),
                      account: a.accountName,
                      first: day(a.otherDate),
                      second: day(a.date),
                    })
                  : a.kind === "subscription"
                    ? t("subscription.body", {
                        description: a.description,
                        amount: money(a.monthlyMinor),
                        yearly: money(a.yearlyMinor),
                        months: a.months,
                      })
                    : t("spike.body", {
                        category: a.category,
                        month: month(a.month),
                        amount: money(a.amountMinor),
                        average: money(a.averageMinor),
                        percent: a.increasePercent,
                      })}
              </p>
              {a.kind === "duplicate" ? (
                <Link
                  href={`/transactions/${a.ids[1]}`}
                  className="self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
                >
                  {t("duplicate.review")}
                </Link>
              ) : a.kind === "subscription" ? (
                <Link
                  href="/recurring/new"
                  className="self-start text-sm font-medium text-primary underline-offset-4 hover:underline"
                >
                  {t("subscription.track")}
                </Link>
              ) : null}
              <ExplainButton enabled={ai} run={() => explainAnomaly({ key: a.key })} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
