"use client";

import { useLocale } from "next-intl";
import { useId, useState } from "react";
import { formatMoney } from "@/lib/money";
import { compactMoney, linear, niceTicks } from "./scale";

export type ForecastChartPoint = { day: string; expectedMinor: number; lowMinor: number; highMinor: number };

const W = 340;
const H = 180;
const M = { top: 12, right: 12, bottom: 24, left: 60 };

/**
 * Expected balance (2px line) with an 80% band (10% wash). Hover or tap a
 * point for its values; the same numbers are in the table below the chart.
 */
export function ForecastChart({
  points,
  currency,
  digits,
  labels,
}: {
  points: ForecastChartPoint[];
  currency: string;
  digits: number;
  labels: { title: string; expected: string; range: string; table: string; date: string };
}) {
  const locale = useLocale();
  const id = useId();
  const [active, setActive] = useState(points.length - 1);
  if (points.length < 2) return null;

  const values = points.flatMap((p) => [p.lowMinor, p.highMinor, p.expectedMinor, 0]);
  const ticks = niceTicks(Math.min(...values), Math.max(...values), 3);
  const y = linear([ticks[0]!, ticks[ticks.length - 1]!], [H - M.bottom, M.top]);
  const x = linear([0, points.length - 1], [M.left, W - M.right]);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.expectedMinor)}`).join("");
  const band =
    points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.highMinor)}`).join("") +
    [...points]
      .reverse()
      .map((p, i) => `L${x(points.length - 1 - i)},${y(p.lowMinor)}`)
      .join("") +
    "Z";
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  const short = (day: string) =>
    new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
  const long = (day: string) =>
    new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(
      new Date(`${day}T00:00:00Z`),
    );
  const current = points[active]!;

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm" aria-live="polite">
        <span className="text-muted-foreground">{long(current.day)}</span>
        <span>
          <span className="font-semibold tabular-nums">{fmt(current.expectedMinor)}</span>{" "}
          <span className="text-xs text-muted-foreground tabular-nums">
            {labels.range}: {fmt(current.lowMinor)} – {fmt(current.highMinor)}
          </span>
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
        <path d={band} className="fill-primary" fillOpacity={0.1} />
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
              {i === 0 ? "" : short(p.day)}
            </text>
            <circle
              cx={x(i)}
              cy={y(p.expectedMinor)}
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
              <th className="py-1 text-right font-medium">{labels.expected}</th>
              <th className="py-1 text-right font-medium">{labels.range}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.day} className="border-t">
                <td className="py-1">{long(p.day)}</td>
                <td className="py-1 text-right">{fmt(p.expectedMinor)}</td>
                <td className="py-1 text-right text-xs">
                  {fmt(p.lowMinor)} – {fmt(p.highMinor)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
