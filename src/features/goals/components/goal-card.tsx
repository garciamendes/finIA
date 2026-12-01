import { getFormatter, getTranslations } from "next-intl/server";
import { Badge } from "@/components/ui/badge";
import { ColorIcon } from "@/components/ui/color-dot";
import { categoryIcon } from "@/features/categories/icons";
import { Link } from "@/i18n/navigation";
import { dayToDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { GoalSummary } from "../queries";

const STATUS_VARIANT = {
  active: null,
  paused: "outline",
  completed: "income",
  archived: "outline",
  overdue: "warning",
} as const;

/** A goal in a list: progress bar, saved of target, next step. */
export async function GoalCard({ goal, currency, locale }: { goal: GoalSummary; currency: string; locale: string }) {
  const t = await getTranslations("goals");
  const format = await getFormatter();
  const fmt = (minor: number) => formatMoney(minor, currency, locale);
  const variant = STATUS_VARIANT[goal.status];
  return (
    <Link
      href={`/goals/${goal.id}`}
      className="flex flex-col gap-3 rounded-card border bg-surface p-4 hover:bg-surface-muted"
      data-testid="goal-card"
    >
      <div className="flex items-center gap-3">
        <ColorIcon color={goal.color} icon={categoryIcon(goal.icon)} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-medium">{goal.name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {goal.targetDate
              ? t("by", {
                  date: format.dateTime(dayToDate(goal.targetDate), {
                    month: "short",
                    year: "numeric",
                    timeZone: "UTC",
                  }),
                })
              : t("noDate")}
          </span>
        </span>
        {variant ? <Badge variant={variant}>{t(`status.${goal.status}`)}</Badge> : null}
      </div>
      <div
        className="h-2 overflow-hidden rounded-pill bg-surface-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={goal.progress}
        aria-label={t("progressLabel", { name: goal.name })}
      >
        <div className="h-full rounded-pill bg-primary" style={{ width: `${goal.progress}%` }} />
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="tabular-nums">
          {t("savedOf", { saved: fmt(goal.savedMinor), target: fmt(goal.targetMinor) })}
        </span>
        {goal.suggestedMonthlyMinor ? (
          <span className="text-xs text-muted-foreground tabular-nums">
            {t("perMonth", { amount: fmt(goal.suggestedMonthlyMinor) })}
          </span>
        ) : null}
      </div>
    </Link>
  );
}
