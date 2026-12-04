"use client";

import { useLocale } from "next-intl";
import { useId, useState } from "react";
import { formatMoney } from "@/lib/money";
import { compactMoney, linear, niceTicks } from "./scale";

export type NetWorthChartPoint = {
  day: string;
  netMinor: number;
  accountsMinor: number;
  investmentsMinor: number;
  debtsMinor: number;
};

const W = 340;
const H = 180;
const M = { top: 12, right: 12, bottom: 24, left: 60 };

/**
 * Net worth over time (2px line over a 10% wash). Hover or tap a month for its
 * breakdown; the same numbers are in the table below the chart.
 */
export function NetWorthChart({
  points,
  currency,
  digits,
  labels,
}: {
  points: NetWorthChartPoint[];
  currency: string;
  digits: number;
  labels: {
    title: string;
    net: string;
    accounts: string;
    investments: string;
    debts: string;
    table: string;
    date: string;
  };
}) {
  const locale = useLocale();
  const id = useId();
  const [active, setActive] = useState(points.length - 1);
  if (points.length < 2) return null;

  const values = points.map((p) => p.netMinor);
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values), 3);
  const y = linear([ticks[0]!, ticks[ticks.length - 1]!], [H - M.bottom, M.top]);
  const x = linear([0, points.length - 1], [M.left, W - M.right]);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.netMinor)}`).join("");
  const area = `${line}L${x(points.length - 1)},${y(0)}L${x(0)},${y(0)}Z`;
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  const short = (day: string) =>
    new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
  const long = (day: string) =>
    new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${day}T00:00:00Z`),
    );
  const current = points[active]!;
  // Thin out month labels on narrow charts: at most ~6 labels.
  const every = Math.ceil(points.length / 6);

  return (
    <figure className="flex flex-col gap-2" data-testid="net-worth-chart">
      <figcaption className="flex flex-col gap-0.5 text-sm" aria-live="polite">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="text-muted-foreground first-letter:uppercase">{long(current.day)}</span>
          <span className="font-semibold tabular-nums">{fmt(current.netMinor)}</span>
        </span>
        <span className="text-xs text-muted-foreground tabular-nums">
          {labels.accounts} {fmt(current.accountsMinor)} · {labels.investments} {fmt(current.investmentsMinor)}
          {current.debtsMinor > 0 ? ` · ${labels.debts} −${fmt(current.debtsMinor)}` : ""}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full max-w-[560px] touch-pan-y select-none"
        role="img"
        aria-labelledby={`${id}-title`}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - rect.left) / rect.width) * W;
          const i = Math.round(((px - M.left) / (W - M.left - M.right)) * (points.length - 1));
          setActive(Math.max(0, Math.min(points.length - 1, i)));
        }}
      >
        <title id={`${id}-title`}>{labels.title}</title>
        {ticks.map((v) => (
          <g key={v}>
            <line
              x1={M.left}
              x2={W - M.right}
              y1={y(v)}
              y2={y(v)}
              className={v === 0 ? "stroke-muted-foreground" : "stroke-chart-grid"}
              strokeWidth={1}
            />
            <text x={M.left - 6} y={y(v)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[10px]">
              {compactMoney(v, currency, locale, digits)}
            </text>
          </g>
        ))}
        <path d={area} className="fill-primary" fillOpacity={0.1} />
        <path
          d={line}
          className="stroke-primary"
          strokeWidth={2}
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <line
          x1={x(active)}
          x2={x(active)}
          y1={M.top}
          y2={H - M.bottom}
          className="stroke-muted-foreground"
          strokeWidth={1}
        />
        {points.map((p, i) => (
          <g key={p.day}>
            <text x={x(i)} y={H - 6} textAnchor="middle" className="fill-muted-foreground text-[10px]">
              {(points.length - 1 - i) % every === 0 ? short(p.day) : ""}
            </text>
            <circle
              cx={x(i)}
              cy={y(p.netMinor)}
              r={i === active ? 5 : 0}
              className="fill-primary stroke-surface"
              strokeWidth={2}
            />
          </g>
        ))}
      </svg>
      <details className="text-sm">
        <summary className="cursor-pointer py-2 text-muted-foreground">{labels.table}</summary>
        <table className="w-full text-left tabular-nums">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="py-1 font-medium">{labels.date}</th>
              <th className="py-1 text-right font-medium">{labels.net}</th>
              <th className="hidden py-1 text-right font-medium sm:table-cell">{labels.accounts}</th>
              <th className="hidden py-1 text-right font-medium sm:table-cell">{labels.investments}</th>
              <th className="hidden py-1 text-right font-medium sm:table-cell">{labels.debts}</th>
            </tr>
          </thead>
          <tbody>
            {[...points].reverse().map((p) => (
              <tr key={p.day} className="border-t">
                <td className="py-1 first-letter:uppercase">{long(p.day)}</td>
                <td className="py-1 text-right">{fmt(p.netMinor)}</td>
                <td className="hidden py-1 text-right sm:table-cell">{fmt(p.accountsMinor)}</td>
                <td className="hidden py-1 text-right sm:table-cell">{fmt(p.investmentsMinor)}</td>
                <td className="hidden py-1 text-right sm:table-cell">{fmt(p.debtsMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
