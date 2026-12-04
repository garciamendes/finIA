import { Lock } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { cn } from "@/lib/utils";
import type { Achievement } from "../achievements";

/** Badges: unlocked ones in color, locked ones greyed with how far along they are. */
export async function AchievementGrid({ items }: { items: Achievement[] }) {
  const t = await getTranslations("engagement");
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4" data-testid="achievements">
      {items.map((a) => (
        <li
          key={a.id}
          className={cn(
            "flex flex-col items-center gap-1.5 rounded-card border p-3 text-center",
            a.unlocked ? "bg-surface shadow-xs" : "bg-surface-muted/50",
          )}
          data-unlocked={a.unlocked}
          data-testid={`achievement-${a.id}`}
        >
          <span
            aria-hidden
            className={cn(
              "relative flex size-12 items-center justify-center rounded-pill text-2xl",
              a.unlocked ? "bg-primary/10" : "bg-surface-muted opacity-50 grayscale",
            )}
          >
            {a.emoji}
            {!a.unlocked ? (
              <Lock className="absolute -right-0.5 -bottom-0.5 size-4 rounded-pill bg-surface p-0.5 text-muted-foreground" />
            ) : null}
          </span>
          <span className={cn("text-xs leading-tight font-semibold", !a.unlocked && "text-muted-foreground")}>
            {t(`achievements.${a.id}`)}
            <span className="sr-only"> ({a.unlocked ? t("unlocked") : t("locked")})</span>
          </span>
          <span className="text-[11px] leading-tight text-muted-foreground">
            {a.unlocked || a.goal === 1
              ? t(`achievementHints.${a.id}`)
              : t("achievementProgress", { current: a.current, goal: a.goal })}
          </span>
        </li>
      ))}
    </ul>
  );
}
