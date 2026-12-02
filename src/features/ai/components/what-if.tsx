"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { dayToDate } from "@/lib/dates";
import { formatMoney, parseAmount } from "@/lib/money";
import { explainSimulation } from "../actions";
import { simulate, type SimulationInput } from "../simulate";
import { ExplainButton } from "./explain-button";

/** What-if simulator: computed in the browser with the same pure function the server uses. */
export function WhatIf({
  base,
  currency,
  ai,
  defaultExtra,
}: {
  base: Omit<SimulationInput, "extraMonthlyMinor">;
  currency: string;
  ai: boolean;
  defaultExtra: string;
}) {
  const t = useTranslations("ai.whatIf");
  const locale = useLocale();
  const format = useFormatter();
  const id = useId();
  const [text, setText] = useState(defaultExtra);
  const extra = parseAmount(text, currency) ?? 0;
  const sim = useMemo(() => simulate({ ...base, extraMonthlyMinor: extra }), [base, extra]);
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const tenths = (n: number) => format.number(n, { maximumFractionDigits: 1 });
  const monthYear = (d: string) => format.dateTime(dayToDate(d), { month: "short", year: "numeric", timeZone: "UTC" });

  return (
    <div className="flex flex-col gap-4" data-testid="what-if">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-extra`}>{t("label")}</Label>
        <Input
          id={`${id}-extra`}
          inputMode="decimal"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="max-w-48"
          aria-describedby={`${id}-hint`}
        />
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {t("hint")}
        </p>
      </div>
      {extra > 0 ? (
        <>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3" aria-live="polite">
            <Stat label={t("in6Months")} value={money(sim.extra6Minor)} />
            <Stat label={t("in12Months")} value={money(sim.extra12Minor)} testId="what-if-12" />
            <Stat
              label={t("surplus")}
              value={money(sim.surplusNewMinor)}
              note={t("from", { value: money(sim.surplusNowMinor) })}
            />
            {sim.savingsRateNew !== null ? (
              <Stat
                label={t("savingsRate")}
                value={`${sim.savingsRateNew}%`}
                note={t("from", { value: `${sim.savingsRateNow}%` })}
              />
            ) : null}
            {sim.emergencyMonthsIn12 !== null ? (
              <Stat
                label={t("emergency")}
                value={t("months", { value: tenths(sim.emergencyMonthsIn12) })}
                note={t("from", { value: t("months", { value: tenths(sim.emergencyMonthsNow ?? 0) }) })}
              />
            ) : null}
          </dl>
          {sim.goals.length > 0 ? (
            <ul className="flex flex-col gap-1 text-sm">
              {sim.goals.map((g) => (
                <li key={g.id}>
                  {g.monthsSaved !== null && g.monthsSaved > 0
                    ? t("goalSooner", { goal: g.name, count: g.monthsSaved, date: monthYear(g.reachedOn) })
                    : t("goalReached", { goal: g.name, date: monthYear(g.reachedOn) })}
                </li>
              ))}
            </ul>
          ) : null}
          <p className="text-xs text-muted-foreground">{t("assumptions")}</p>
          <ExplainButton key={extra} enabled={ai} run={() => explainSimulation({ extraMonthlyMinor: extra })} />
        </>
      ) : null}
    </div>
  );
}

function Stat({ label, value, note, testId }: { label: string; value: string; note?: string; testId?: string }) {
  return (
    <div className="flex flex-col rounded-md border px-3 py-2">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums" data-testid={testId}>
        {value}
      </dd>
      {note ? <dd className="text-xs text-muted-foreground">{note}</dd> : null}
    </div>
  );
}
