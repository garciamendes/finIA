import { getFormatter, getTranslations } from "next-intl/server";
import { addMonths, daysBetween, dayToDate, monthEnd } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { Locale } from "@/i18n/routing";
import { CHALLENGE_EMOJI } from "../challenges";
import type { ChallengeView } from "../queries";
import { DropChallenge } from "./drop-challenge";

/** Title of a challenge, shared by the card and the weekly push. */
export async function challengeTitle(c: ChallengeView, locale: string): Promise<string> {
  const t = await getTranslations({ locale: locale as Locale, namespace: "engagement" });
  const format = await getFormatter({ locale: locale as Locale });
  switch (c.kind) {
    case "no_category":
      return t("kinds.noCategoryTitle", { days: c.goal, category: c.category?.name ?? "?" });
    case "spend_less":
      return t("kinds.spendLessTitle", {
        month: format.dateTime(dayToDate(addMonths(c.month, -1)), { month: "long", timeZone: "UTC" }),
      });
    case "no_spend_days":
      return t("kinds.noSpendDaysTitle", { days: c.goal });
    case "daily_log":
      return t("kinds.dailyLogTitle");
  }
}

/** One challenge with its progress bar and result. */
export async function ChallengeCard({
  challenge: c,
  today,
  currency,
  locale,
  canDrop = false,
  compact = false,
}: {
  challenge: ChallengeView;
  today: string;
  currency: string;
  locale: string;
  canDrop?: boolean;
  compact?: boolean;
}) {
  const t = await getTranslations("engagement");
  const title = await challengeTitle(c, locale);
  const ratio = c.goal > 0 ? Math.min(1, c.current / c.goal) : 0;
  const daysLeft = Math.max(0, daysBetween(today, monthEnd(c.month)));
  const money = (minor: number) => formatMoney(minor, currency, locale);
  const progress =
    c.kind === "spend_less"
      ? t("progressMoney", { spent: money(c.current), limit: money(c.goal) })
      : t("progressDays", { current: c.current, goal: c.goal });
  const status =
    c.status === "won" ? t("statusWon") : c.status === "lost" ? t("statusLost") : t("daysLeft", { count: daysLeft });
  const fill =
    c.status === "won"
      ? "bg-income"
      : c.status === "lost"
        ? "bg-expense/60"
        : c.kind === "spend_less" && ratio >= 0.8
          ? "bg-warning"
          : "bg-primary";

  return (
    <div
      className={cn("flex items-center gap-3", !compact && "rounded-card border bg-surface p-4 shadow-xs")}
      data-testid="challenge"
      data-status={c.status}
    >
      <span
        aria-hidden
        className={cn(
          "flex size-11 shrink-0 items-center justify-center rounded-pill text-xl",
          c.status === "won"
            ? "wiggle-in bg-income/15"
            : c.status === "lost"
              ? "bg-surface-muted grayscale"
              : "bg-primary/10",
        )}
      >
        {c.status === "won" ? "🏆" : CHALLENGE_EMOJI[c.kind]}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="font-medium">{title}</span>
        <div
          className="h-2 overflow-hidden rounded-pill bg-surface-muted"
          role="progressbar"
          aria-label={title}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(ratio * 100)}
          aria-valuetext={progress}
        >
          <div
            className={cn("h-full rounded-pill transition-all", fill)}
            style={{ width: `${Math.max(4, ratio * 100)}%` }}
          />
        </div>
        <div className="flex items-baseline justify-between gap-2 text-xs">
          <span className="text-muted-foreground">{progress}</span>
          <span
            className={cn(
              "shrink-0 font-medium",
              c.status === "won" ? "text-income" : c.status === "lost" ? "text-expense" : "text-muted-foreground",
            )}
          >
            {status}
          </span>
        </div>
      </div>
      {canDrop && c.status === "active" ? <DropChallenge id={c.id} title={title} /> : null}
    </div>
  );
}
