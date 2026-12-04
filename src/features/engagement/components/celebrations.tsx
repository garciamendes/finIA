import { getTranslations } from "next-intl/server";
import type { Engagement } from "../queries";
import { AchievementWatcher } from "./achievement-watcher";
import { challengeTitle } from "./challenge-card";

/** Mounts the watcher with everything worth a party: unlocked achievements and challenges won. */
export async function Celebrations({
  householdId,
  engagement,
  locale,
}: {
  householdId: string;
  engagement: Engagement;
  locale: string;
}) {
  const t = await getTranslations("engagement");
  const won = [...engagement.current, ...engagement.past].filter((c) => c.status === "won");
  const items = [
    ...engagement.achievements
      .filter((a) => a.unlocked)
      .map((a) => ({ id: a.id, emoji: a.emoji, label: t(`achievements.${a.id}`) })),
    ...(await Promise.all(
      won.map(async (c) => ({ id: `challenge:${c.id}`, emoji: "🏆", label: await challengeTitle(c, locale) })),
    )),
  ];
  return <AchievementWatcher householdId={householdId} items={items} />;
}
