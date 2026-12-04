import { ChevronRight } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { ChallengeView } from "../queries";
import { ChallengeCard } from "./challenge-card";

/** Home: this month's challenges, or an invitation to pick one. */
export async function HomeChallenges({
  challenges,
  canPlay,
  today,
  currency,
  locale,
}: {
  challenges: ChallengeView[];
  canPlay: boolean;
  today: string;
  currency: string;
  locale: string;
}) {
  const t = await getTranslations("engagement");
  if (challenges.length === 0) {
    if (!canPlay) return null;
    return (
      <Link
        href="/challenges"
        className="flex items-center gap-3 rounded-card border border-dashed border-primary/40 bg-primary/5 p-4 hover:bg-primary/10"
        data-testid="challenge-invite"
      >
        <span aria-hidden className="wiggle-in text-2xl">
          💪
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
          <span className="font-medium">{t("homeInviteTitle")}</span>
          <span className="text-muted-foreground">{t("homeInviteBody")}</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
    );
  }
  return (
    <section className="flex flex-col gap-2" aria-labelledby="home-challenges-heading">
      <div className="flex items-center justify-between px-1">
        <h2 id="home-challenges-heading" className="text-base font-semibold">
          {t("homeTitle")}
        </h2>
        <Link href="/challenges" className="text-sm font-medium text-primary">
          {t("seeAll")}
        </Link>
      </div>
      <ul className="flex flex-col divide-y rounded-card border bg-surface px-4 shadow-xs">
        {challenges.map((c) => (
          <li key={c.id} className="py-3">
            <ChallengeCard challenge={c} today={today} currency={currency} locale={locale} compact />
          </li>
        ))}
      </ul>
    </section>
  );
}
