import { AlertTriangle, ChevronRight, ShieldCheck } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { CountUpMoney } from "@/components/ui/count-up";
import { Link } from "@/i18n/navigation";
import { dayToDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { monthMood } from "../delight";
import { summaryBar, type CashRunway, type MonthSummary } from "../month-summary";

/** Striped fill for money that is committed but not paid yet. */
const TO_PAY_FILL =
  "repeating-linear-gradient(135deg, var(--palette-violet) 0 5px, color-mix(in oklab, var(--palette-violet) 55%, transparent) 5px 10px)";

/** Chip colors per month mood (tinted backgrounds keep the text readable in both themes). */
const MOOD_STYLE = {
  fresh: "bg-primary/10 text-primary",
  tight: "bg-expense/10 text-expense",
  allPaid: "bg-income/10 text-income",
  onTrack: "bg-income/10 text-income",
} as const;

/** Home hero: balance, end-of-month forecast and where this month's money goes. */
export async function MonthSummaryCard({
  summary,
  balanceMinor,
  forecastMinor,
  runway,
  today,
  currency,
  locale,
}: {
  summary: MonthSummary;
  balanceMinor: number;
  forecastMinor: number | null;
  /** Lowest cash point before the next income; null hides the line. */
  runway: CashRunway | null;
  today: string;
  currency: string;
  locale: string;
}) {
  const t = await getTranslations("home");
  const format = await getFormatter();
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  const day = (d: string) => format.dateTime(dayToDate(d), { day: "numeric", month: "short", timeZone: "UTC" });
  const month = format.dateTime(dayToDate(today), { month: "long", timeZone: "UTC" });
  const bar = summaryBar(summary);
  const short = summary.leftMinor < 0;
  const mood = monthMood(summary);

  return (
    <section
      aria-labelledby="month-summary-heading"
      className="relative flex flex-col gap-4 rounded-card border bg-surface p-5 shadow-xs"
      data-testid="month-summary"
    >
      <span
        className={cn(
          "wiggle-in pointer-events-none absolute top-4 right-4 rounded-pill px-2.5 py-1 text-xs font-semibold",
          MOOD_STYLE[mood],
        )}
        data-testid="month-mood"
        data-mood={mood}
      >
        {t(`mood.${mood}`)}
      </span>
      <Link href="/accounts" className="-m-2 flex flex-col gap-1 rounded-md p-2 hover:bg-surface-muted">
        <h2 id="month-summary-heading" className="text-sm text-muted-foreground first-letter:uppercase">
          {t("balanceNow", { month })}
        </h2>
        <CountUpMoney
          minor={balanceMinor}
          currency={currency}
          locale={locale}
          className={cn(
            "text-[34px] leading-tight font-bold tracking-tight tabular-nums",
            balanceMinor < 0 && "text-expense",
          )}
          data-testid="total-balance"
        />
      </Link>
      {forecastMinor !== null ? (
        <Link
          href="/insights"
          className="-mt-3 flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground"
          data-testid="forecast-eom"
        >
          {t("forecastOn")}
          <span className={cn("font-semibold tabular-nums", forecastMinor < 0 ? "text-expense" : "text-income")}>
            {fmt(forecastMinor)}
          </span>
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      ) : null}

      <div
        className="flex h-3 overflow-hidden rounded-pill bg-surface-muted"
        role="img"
        aria-label={t("barLabel", {
          spent: fmt(summary.spentMinor),
          toPay: fmt(summary.toPayMinor),
          left: fmt(summary.leftMinor),
        })}
      >
        <div className="h-full bg-expense" style={{ width: `${bar.spent}%` }} />
        <div className="h-full" style={{ width: `${bar.toPay}%`, background: TO_PAY_FILL }} />
        <div
          className="h-full bg-[color-mix(in_oklab,var(--income)_40%,var(--surface-muted))]"
          style={{ width: `${bar.left}%` }}
        />
      </div>

      <dl className="grid grid-cols-3 gap-1.5">
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-2 shrink-0 rounded-pill bg-expense" aria-hidden />
            {t("spent")}
          </dt>
          <dd
            className="text-[clamp(13px,3.9vw,16px)] font-semibold whitespace-nowrap tabular-nums"
            data-testid="month-spent"
          >
            {fmt(summary.spentMinor)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-2 shrink-0 rounded-pill bg-[var(--palette-violet)]" aria-hidden />
            {t("toPay")}
          </dt>
          <dd
            className="text-[clamp(13px,3.9vw,16px)] font-semibold whitespace-nowrap tabular-nums"
            data-testid="month-to-pay"
          >
            {fmt(summary.toPayMinor)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span
              className="size-2 shrink-0 rounded-pill bg-[color-mix(in_oklab,var(--income)_50%,var(--surface-muted))]"
              aria-hidden
            />
            {short ? t("short") : t("left")}
          </dt>
          <dd
            className={cn(
              "text-[clamp(13px,3.9vw,16px)] font-semibold whitespace-nowrap tabular-nums",
              short ? "text-expense" : "text-income",
            )}
            data-testid="month-left"
          >
            {fmt(Math.abs(summary.leftMinor))}
          </dd>
        </div>
      </dl>
      <p className="-mt-2 text-xs text-muted-foreground">
        {summary.toReceiveMinor > 0 ? t("leftNoteWithIncome", { amount: fmt(summary.toReceiveMinor) }) : t("leftNote")}
      </p>
      {runway ? (
        runway.lowMinor < 0 ? (
          <div
            className="flex items-start gap-3 rounded-card bg-expense/10 p-3 text-sm"
            role="status"
            data-testid="cash-runway"
            data-state="short"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-expense" aria-hidden />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium text-expense">
                {t("runway.short", { date: day(runway.lowOn), amount: fmt(-runway.lowMinor) })}
              </span>
              <span className="text-muted-foreground">
                {runway.incomeOn ? t("runway.shortIncome", { date: day(runway.incomeOn) }) : t("runway.shortMonth")}
              </span>
            </span>
          </div>
        ) : (
          <p
            className="-mt-1 flex items-start gap-2 text-xs text-muted-foreground"
            data-testid="cash-runway"
            data-state="ok"
          >
            <ShieldCheck className="size-4 shrink-0 text-income" aria-hidden />
            <span>
              {runway.incomeOn
                ? t("runway.okIncome", { date: day(runway.incomeOn), amount: fmt(runway.lowMinor) })
                : t("runway.okMonth", { amount: fmt(runway.lowMinor) })}
            </span>
          </p>
        )
      ) : null}
    </section>
  );
}
