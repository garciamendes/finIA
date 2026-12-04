"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { toast } from "sonner";
import { celebrate } from "@/lib/celebrate";
import { newlyUnlocked } from "../achievements";

type Item = { id: string; label: string; emoji: string };

/**
 * Celebrates achievements and challenges won since this device last saw them
 * (confetti plus a toast), once no other toast is showing. What was seen is
 * kept per household in localStorage; the first visit only records the current state.
 */
export function AchievementWatcher({ householdId, items }: { householdId: string; items: Item[] }) {
  const t = useTranslations("engagement");
  const ids = items.map((i) => i.id).join("|");
  useEffect(() => {
    // Automated browsers (e2e) skip celebrations, like the splash (ADR-041).
    if (navigator.webdriver) return;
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
    // Wait until other toasts (like "Saved · Undo") are gone, so the party never
    // covers them. Remember inside the timer, so an effect cancelled early
    // celebrates on its next run.
    let timer = 0;
    let tries = 0;
    const party = () => {
      if (toast.getToasts().length > 0 && tries++ < 20) {
        timer = window.setTimeout(party, 1500);
        return;
      }
      remember();
      celebrate();
      for (const id of fresh) {
        const item = items.find((i) => i.id === id)!;
        toast.success(`${item.emoji} ${t("unlockedToast")}`, { description: item.label });
      }
    };
    timer = window.setTimeout(party, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ids` captures items
  }, [householdId, ids]);
  return null;
}
