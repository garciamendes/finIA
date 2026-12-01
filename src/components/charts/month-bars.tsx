"use client";

import { useLocale } from "next-intl";
import { useId, useState } from "react";
import { formatMoney } from "@/lib/money";
import { compactMoney, linear, niceTicks } from "./scale";

const W = 340;
const H = 170;
const M = { top: 10, right: 8, bottom: 22, left: 58 };
const BAR = 12;
const GAP = 2;

/** Income vs expenses per month: paired columns, legend above, values on hover/tap and in a table. */
export function MonthBars({
  months,
  currency,
  digits,
  labels,
}: {
  months: Array<{ month: string; incomeMinor: number; expenseMinor: number }>;
  currency: string;
  digits: number;
  labels: { title: string; income: string; expense: string; table: string; month: string };
}) {
  const locale = useLocale();
  const id = useId();
  const [active, setActive] = useState(months.length - 1);
  const ticks = niceTicks(0, Math.max(1, ...months.flatMap((m) => [m.incomeMinor, m.expenseMinor])), 3);
  const y = linear([0, ticks[ticks.length - 1]!], [H - M.bottom, M.top]);
  const slot = (W - M.left - M.right) / months.length;
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  const monthLabel = (m: string, style: "short" | "long") =>
    new Intl.DateTimeFormat(locale, {
      month: style,
      ...(style === "long" ? { year: "numeric" } : {}),
      timeZone: "UTC",
    }).format(new Date(`${m}T00:00:00Z`));
  // 4px rounded data end, square at the baseline.
  const column = (cx: number, value: number) => {
    const top = y(value);
    const base = y(0);
    const h = base - top;
    if (h <= 0) return "";
    const r = Math.min(4, h);
    return `M${cx},${base}V${top + r}Q${cx},${top} ${cx + r},${top}H${cx + BAR - r}Q${cx + BAR},${top} ${cx + BAR},${top + r}V${base}Z`;
  };
  const current = months[active];

  return (
    <figure className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-chart-income" aria-hidden />
          {labels.income}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm bg-chart-expense" aria-hidden />
          {labels.expense}
        </span>
      </div>
      {current ? (
        <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm" aria-live="polite">
          <span className="text-muted-foreground first-letter:uppercase">{monthLabel(current.month, "long")}</span>
          <span className="tabular-nums">
            +{fmt(current.incomeMinor)} · −{fmt(current.expenseMinor)}
          </span>
        </figcaption>
      ) : null}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full max-w-[560px] touch-pan-y select-none"
        role="img"
        aria-labelledby={`${id}-title`}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - rect.left) / rect.width) * W;
          setActive(Math.max(0, Math.min(months.length - 1, Math.floor((px - M.left) / slot))));
        }}
      >
        <title id={`${id}-title`}>{labels.title}</title>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={M.left} x2={W - M.right} y1={y(v)} y2={y(v)} className="stroke-chart-grid" strokeWidth={1} />
            <text x={M.left - 6} y={y(v)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[10px]">
              {compactMoney(v, currency, locale, digits)}
            </text>
          </g>
        ))}
        {months.map((m, i) => {
          const cx = M.left + slot * i + slot / 2 - BAR - GAP / 2;
          return (
            <g key={m.month}>
              {i === active ? (
                <rect
                  x={M.left + slot * i}
                  y={M.top}
                  width={slot}
                  height={H - M.bottom - M.top}
                  className="fill-surface-muted"
                />
              ) : null}
              <path d={column(cx, m.incomeMinor)} className="fill-chart-income" />
              <path d={column(cx + BAR + GAP, m.expenseMinor)} className="fill-chart-expense" />
              <text
                x={M.left + slot * i + slot / 2}
                y={H - 6}
                textAnchor="middle"
                className="fill-muted-foreground text-[10px]"
              >
                {monthLabel(m.month, "short")}
              </text>
            </g>
          );
        })}
      </svg>
      <details className="text-sm">
        <summary className="cursor-pointer py-2 text-muted-foreground">{labels.table}</summary>
        <table className="w-full text-left tabular-nums">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-1 font-medium">{labels.month}</th>
              <th className="py-1 text-right font-medium">{labels.income}</th>
              <th className="py-1 text-right font-medium">{labels.expense}</th>
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month} className="border-t">
                <td className="py-1 first-letter:uppercase">{monthLabel(m.month, "long")}</td>
                <td className="py-1 text-right">{fmt(m.incomeMinor)}</td>
                <td className="py-1 text-right">{fmt(m.expenseMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
