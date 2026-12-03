import { AlarmClock, CalendarClock, CreditCard } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { ColorIcon } from "@/components/ui/color-dot";
import { categoryIcon } from "@/features/categories/icons";
import type { UpcomingEntry } from "@/features/recurring/components/upcoming-list";
import type { UpcomingBill } from "../../recurring/queries";
import { Link } from "@/i18n/navigation";
import { daysBetween, dayToDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { DUE_SOON_DAYS, dueUrgency, type DueSoonUrgency } from "../due-soon";

type Due = UpcomingBill | UpcomingEntry;

const tone: Record<DueSoonUrgency, { card: string; pill: string; icon: string }> = {
  late: {
    card: "border-expense/40 bg-expense/5",
    pill: "bg-expense text-background",
    icon: "rose",
  },
  today: {
    card: "border-expense/40 bg-expense/5",
    pill: "bg-expense/15 text-expense",
    icon: "rose",
  },
  soon: {
    card: "border-warning/50 bg-warning/5",
    pill: "bg-warning/15 text-[var(--palette-amber)]",
    icon: "amber",
  },
  later: {
    card: "bg-surface",
    pill: "bg-surface-muted text-muted-foreground",
    icon: "slate",
  },
};

/**
 * "Due soon": a swipeable shelf with what is overdue or due in the next days,
 * plus each card's next invoice, so the closest bills stand out above the
 * full monthly list.
 */
export async function DueSoon({
  items,
  today,
  currency,
  locale,
}: {
  items: Due[];
  today: string;
  currency: string;
  locale: string;
}) {
  if (items.length === 0) return null;
  const t = await getTranslations("home");
  const tr = await getTranslations("recurring");
  const format = await getFormatter();
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  const day = (d: string) =>
    format.dateTime(dayToDate(d), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

  const amountOf = (b: Due) => (b.kind === "entry" ? b.item.amountMinor : b.amountMinor);
  const overdueOf = (b: Due) => b.kind === "invoice" && b.overdue;
  const weekTotal = items
    .filter((b) => daysBetween(today, b.dueOn) <= DUE_SOON_DAYS)
    .reduce((sum, b) => sum + amountOf(b), 0);
  const lateCount = items.filter((b) => dueUrgency(b.dueOn, today, overdueOf(b)) === "late").length;

  const countdown = (b: Due, urgency: DueSoonUrgency) => {
    const n = daysBetween(today, b.dueOn);
    if (urgency === "late") return n < 0 ? t("dueSoonLateFor", { count: -n }) : t("late");
    if (urgency === "today") return t("dueToday");
    return t("dueSoonIn", { count: n });
  };

  return (
    <section className="flex flex-col gap-2" aria-labelledby="due-soon-heading" data-testid="due-soon">
      <div className="flex items-end justify-between gap-3 px-1">
        <h2 id="due-soon-heading" className="flex items-center gap-1.5 text-base font-semibold">
          <AlarmClock className="size-4 text-primary" aria-hidden />
          {t("dueSoonTitle")}
        </h2>
        <span className="text-right text-xs text-muted-foreground">
          {lateCount
            ? t("dueSoonLateCount", { count: lateCount })
            : t("dueSoonTotal", { amount: fmt(weekTotal), days: DUE_SOON_DAYS })}
        </span>
      </div>
      <ul
        className="-mx-4 flex snap-x snap-mandatory scroll-px-4 [scrollbar-width:none] gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden"
        aria-label={t("dueSoonTitle")}
      >
        {items.map((b) => {
          const urgency = dueUrgency(b.dueOn, today, overdueOf(b));
          const style = tone[urgency];
          const href =
            b.kind === "entry"
              ? `/transactions/${b.item.id}`
              : b.kind === "rule"
                ? `/recurring/${b.ruleId}`
                : `/accounts/${b.accountId}/invoices?month=${b.month.slice(0, 7)}`;
          const category = b.kind === "entry" ? b.item.category : b.kind === "rule" ? b.category : null;
          const title =
            b.kind === "entry"
              ? b.item.description || b.item.category?.name || tr("untitled")
              : b.kind === "rule"
                ? (b.title ?? b.category?.name ?? tr("untitled"))
                : tr("invoiceOf", { account: b.accountName });
          const closing =
            b.kind === "invoice"
              ? today < b.closesOn
                ? t("dueSoonClosesOn", {
                    date: format.dateTime(dayToDate(b.closesOn), { day: "numeric", month: "short", timeZone: "UTC" }),
                  })
                : t("dueSoonClosed")
              : null;

          return (
            <li key={b.key} className="w-[46%] min-w-40 shrink-0 snap-start md:w-auto md:min-w-0">
              <Link
                href={href}
                data-urgency={urgency}
                className={cn(
                  "flex h-full flex-col gap-2.5 rounded-card border p-3 shadow-xs transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-ring",
                  style.card,
                )}
              >
                <span
                  className={cn(
                    "w-fit rounded-pill px-2 py-0.5 text-[11px] leading-4 font-semibold whitespace-nowrap",
                    style.pill,
                  )}
                >
                  {countdown(b, urgency)}
                </span>
                <span className="flex min-w-0 items-center gap-2">
                  {b.kind === "invoice" ? (
                    <ColorIcon size="sm" color={style.icon} icon={CreditCard} />
                  ) : category ? (
                    <ColorIcon size="sm" color={category.color} icon={categoryIcon(category.icon)} />
                  ) : (
                    <ColorIcon size="sm" color="violet" icon={CalendarClock} />
                  )}
                  <span className="line-clamp-2 min-w-0 text-sm leading-tight font-medium">{title}</span>
                </span>
                <span className="text-xl leading-7 font-bold tracking-tight whitespace-nowrap tabular-nums">
                  {fmt(amountOf(b))}
                </span>
                <span className="mt-auto flex min-w-0 flex-col text-xs text-muted-foreground">
                  <span className="truncate first-letter:uppercase">{day(b.dueOn)}</span>
                  {closing ? <span className="truncate">{closing}</span> : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
