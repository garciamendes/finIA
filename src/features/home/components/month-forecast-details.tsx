import { ChevronDown, ChevronRight } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { dayToDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { forecastPath, type MonthForecast } from "../month-forecast";

const CHART_W = 300;
const CHART_H = 64;

/**
 * "Where cash lands at the month's end" inside the home hero (ADR-051): one
 * line that opens into a small chart of cash day by day and the sum behind it.
 * A native <details>, so it works without JavaScript.
 */
export async function MonthForecastDetails({
  forecast,
  paceDays,
  currency,
  locale,
}: {
  forecast: MonthForecast;
  /** Days of history behind the everyday spending average. */
  paceDays: number;
  currency: string;
  locale: string;
}) {
  const t = await getTranslations("home.forecast");
  const format = await getFormatter();
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  const day = (d: string) => format.dateTime(dayToDate(d), { day: "numeric", month: "short", timeZone: "UTC" });
  const end = day(forecast.endOn);
  const negative = forecast.endMinor < 0;
  const dipsBelow = forecast.low.balanceMinor < 0;
  const chart = forecastPath(forecast.days, CHART_W, CHART_H);
  const lowIndex = forecast.days.indexOf(forecast.low);
  const showLow = lowIndex > 0 && lowIndex < forecast.days.length - 1;
  const area = `${chart.line} L${CHART_W} ${CHART_H} L0 ${CHART_H} Z`;
  const tone = negative || dipsBelow ? "var(--expense)" : "var(--income)";

  const rows: Array<{ key: string; label: string; hint?: string; minor: number; sign: "" | "-" | "+" }> = [
    { key: "start", label: t("start"), hint: t("startHint"), minor: forecast.startMinor, sign: "" },
  ];
  if (forecast.billsMinor) rows.push({ key: "bills", label: t("bills"), minor: forecast.billsMinor, sign: "-" });
  if (forecast.invoicesMinor)
    rows.push({ key: "invoices", label: t("invoices"), minor: forecast.invoicesMinor, sign: "-" });
  if (forecast.incomeMinor) rows.push({ key: "income", label: t("income"), minor: forecast.incomeMinor, sign: "+" });
  if (forecast.daysLeft > 0)
    rows.push({
      key: "everyday",
      label: t("everyday"),
      hint: t("everydayHint", { amount: fmt(forecast.dailySpendMinor), days: forecast.daysLeft }),
      minor: forecast.everydayMinor,
      sign: "-",
    });

  return (
    <details className="group -mt-3" data-testid="month-forecast">
      <summary className="flex cursor-pointer list-none items-center gap-1 text-sm text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden">
        {t("summary", { date: end })}
        <span
          className={cn("font-semibold tabular-nums", negative ? "text-expense" : "text-income")}
          data-testid="forecast-eom"
        >
          {fmt(forecast.endMinor)}
        </span>
        <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-3 flex flex-col gap-3 rounded-card bg-surface-muted p-3">
        <figure className="flex flex-col gap-1">
          <svg
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            className="h-16 w-full overflow-visible"
            role="img"
            aria-label={t("chartLabel", {
              start: fmt(forecast.startMinor),
              end: fmt(forecast.endMinor),
              date: end,
              low: fmt(forecast.low.balanceMinor),
              lowDate: day(forecast.low.day),
            })}
            data-testid="forecast-chart"
          >
            <path d={area} fill={tone} opacity={0.12} />
            {chart.zeroY !== null ? (
              <line
                x1={0}
                x2={CHART_W}
                y1={chart.zeroY}
                y2={chart.zeroY}
                stroke="var(--text-muted)"
                strokeDasharray="3 3"
                strokeWidth={1}
                opacity={0.6}
              />
            ) : null}
            <path d={chart.line} fill="none" stroke={tone} strokeWidth={2} strokeLinejoin="round" />
            {showLow ? (
              <circle
                cx={chart.x(lowIndex)}
                cy={chart.y(forecast.low.balanceMinor)}
                r={3.5}
                fill="var(--surface)"
                stroke={tone}
                strokeWidth={2}
              />
            ) : null}
            <circle cx={chart.x(forecast.days.length - 1)} cy={chart.y(forecast.endMinor)} r={3.5} fill={tone} />
          </svg>
          <figcaption className="flex justify-between text-xs text-muted-foreground">
            <span>{t("today")}</span>
            {showLow ? (
              <span className={cn(dipsBelow && "font-medium text-expense")} data-testid="forecast-low">
                {t(dipsBelow ? "lowNegative" : "low", { date: day(forecast.low.day) })}
              </span>
            ) : null}
            <span>{end}</span>
          </figcaption>
        </figure>

        <dl className="flex flex-col gap-1.5 text-sm">
          {rows.map((row) => (
            <div
              key={row.key}
              className="flex items-baseline justify-between gap-3"
              data-testid={`forecast-${row.key}`}
            >
              <dt className="flex min-w-0 flex-col">
                <span>{row.label}</span>
                {row.hint ? <span className="text-xs text-muted-foreground">{row.hint}</span> : null}
              </dt>
              <dd
                className={cn(
                  "shrink-0 font-medium whitespace-nowrap tabular-nums",
                  row.sign === "+" && "text-income",
                  row.sign === "-" && "text-muted-foreground",
                )}
              >
                {row.sign === "-" ? "− " : row.sign === "+" ? "+ " : ""}
                {fmt(row.minor)}
              </dd>
            </div>
          ))}
          <div className="mt-1 flex items-baseline justify-between gap-3 border-t pt-2 font-semibold">
            <dt>{t("end", { date: end })}</dt>
            <dd className={cn("whitespace-nowrap tabular-nums", negative ? "text-expense" : "text-income")}>
              {fmt(forecast.endMinor)}
            </dd>
          </div>
        </dl>

        <p className="text-xs text-muted-foreground">
          {paceDays > 0 ? t("note", { days: paceDays }) : t("noteNoHistory")}
        </p>
        <Link
          href="/insights"
          className="-mb-1 flex items-center gap-1 self-start text-xs font-medium text-primary"
          data-testid="forecast-more"
        >
          {t("more")}
          <ChevronRight className="size-3.5" aria-hidden />
        </Link>
      </div>
    </details>
  );
}
