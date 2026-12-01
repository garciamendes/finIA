import { Activity, ChevronRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import type { HealthScore } from "../score";

/** Hero number + meter for the health score. Links to the breakdown when `href` is set. */
export async function ScoreCard({ score, href }: { score: HealthScore; href?: "/insights" }) {
  const t = await getTranslations("insights");
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Activity className="size-4" aria-hidden />
            {t("scoreTitle")}
          </span>
          {score.score === null ? (
            <span className="text-sm">{t("scoreNotEnough")}</span>
          ) : (
            <span className="flex items-baseline gap-2">
              <span className="text-[40px] leading-none font-semibold tabular-nums" data-testid="health-score">
                {score.score}
              </span>
              <span className="text-sm text-muted-foreground">/ 100 · {t(`band.${score.band!}`)}</span>
            </span>
          )}
        </div>
        {href ? <ChevronRight className="mt-1 size-5 text-muted-foreground" aria-hidden /> : null}
      </div>
      {score.score !== null ? (
        <div
          className="h-2 overflow-hidden rounded-pill bg-surface-muted"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={score.score}
          aria-label={t("scoreTitle")}
        >
          <div className="h-full rounded-pill bg-primary" style={{ width: `${score.score}%` }} />
        </div>
      ) : null}
    </>
  );
  const className = "flex flex-col gap-3 rounded-card border bg-surface p-5";
  return href ? (
    <Link href={href} className={cn(className, "hover:bg-surface-muted")}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}
