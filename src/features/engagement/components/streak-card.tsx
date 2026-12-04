import { getFormatter, getTranslations } from "next-intl/server";
import { dayToDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { Engagement } from "../queries";

/** Logging streak: days in a row, the best run and the last seven days. */
export async function StreakCard({ streak, week }: Pick<Engagement, "streak" | "week">) {
  const t = await getTranslations("engagement");
  const format = await getFormatter();
  const alive = streak.current > 0;
  return (
    <section
      aria-labelledby="streak-heading"
      className="flex flex-col gap-4 rounded-card border bg-surface p-5 shadow-xs"
      data-testid="streak-card"
    >
      <div className="flex items-center gap-4">
        <span
          aria-hidden
          className={cn(
            "flex size-14 shrink-0 items-center justify-center rounded-pill text-3xl",
            alive ? "wiggle-in bg-warning/15" : "bg-surface-muted grayscale",
          )}
        >
          🔥
        </span>
        <div className="flex flex-col">
          <h2 id="streak-heading" className="text-sm text-muted-foreground">
            {t("streakTitle")}
          </h2>
          <p className="text-xl font-bold tracking-tight" data-testid="streak-current">
            {t("streakDays", { count: streak.current })}
          </p>
          <p className="text-sm text-muted-foreground">
            {!alive ? t("streakStart") : streak.loggedToday ? t("streakKept") : t("streakAtRisk")}
            {streak.best > streak.current ? ` · ${t("streakBest", { count: streak.best })}` : ""}
          </p>
        </div>
      </div>
      <ol className="grid grid-cols-7 gap-1.5" aria-label={t("lastSevenDays")}>
        {week.map((d, i) => (
          <li key={d.day} className="flex flex-col items-center gap-1">
            <span
              className={cn(
                "flex size-8 items-center justify-center rounded-pill text-sm",
                d.logged ? "bg-warning/20" : "border border-dashed",
                i === week.length - 1 && "ring-2 ring-primary/40",
              )}
              aria-label={`${format.dateTime(dayToDate(d.day), { weekday: "long", timeZone: "UTC" })}: ${d.logged ? t("logged") : t("notLogged")}`}
            >
              {d.logged ? "🔥" : ""}
            </span>
            <span aria-hidden className="text-[11px] text-muted-foreground uppercase">
              {format.dateTime(dayToDate(d.day), { weekday: "narrow", timeZone: "UTC" })}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Small streak pill for the home header; hidden until there is a streak. */
export async function StreakChip({ streak }: Pick<Engagement, "streak">) {
  if (streak.current < 1) return null;
  const t = await getTranslations("engagement");
  return (
    <span
      className={cn(
        "wiggle-in inline-flex items-center gap-1 rounded-pill px-2.5 py-1 text-xs font-semibold",
        streak.loggedToday ? "bg-warning/15 text-foreground" : "border border-dashed border-warning text-foreground",
      )}
      data-testid="streak-chip"
    >
      <span aria-hidden>🔥</span>
      {streak.loggedToday
        ? t("streakChip", { count: streak.current })
        : t("streakChipAtRisk", { count: streak.current })}
    </span>
  );
}
