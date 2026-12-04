"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { toast } from "sonner";
import { celebrate } from "@/lib/celebrate";
import { newlyUnlocked } from "../achievements";

type Item = { id: string; label: string; emoji: string };

/**
 * Celebrates achievements and challenges won since this device last saw them
 * (confetti plus a toast). What was seen is kept per household in localStorage;
 * the first visit only records the current state.
 */
export function AchievementWatcher({ householdId, items }: { householdId: string; items: Item[] }) {
  const t = useTranslations("engagement");
  const ids = items.map((i) => i.id).join("|");
  useEffect(() => {
    const key = `byemoney:seen:${householdId}`;
    let seen: string[] | null = null;
    try {
      const raw = window.localStorage.getItem(key);
      seen = raw ? (JSON.parse(raw) as string[]) : null;
    } catch {
      return;
    }
    const all = items.map((i) => i.id);
    const fresh = newlyUnlocked(all, seen);
    const remember = () => {
      try {
        window.localStorage.setItem(key, JSON.stringify([...new Set([...(seen ?? []), ...all])]));
      } catch {
        // Storage blocked: nothing to remember.
      }
    };
    if (fresh.length === 0) {
      remember();
      return;
    }
    // Remember inside the timer, so an effect that is cancelled early celebrates on the next run.
    const timer = window.setTimeout(() => {
      remember();
      celebrate();
      for (const id of fresh) {
        const item = items.find((i) => i.id === id)!;
        toast.success(`${item.emoji} ${t("unlockedToast")}`, { description: item.label });
      }
    }, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ids` captures items
  }, [householdId, ids]);
  return null;
}
