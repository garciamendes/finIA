"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import { toast } from "sonner";
import type { LiveResponse } from "@/app/api/live/route";
import { useRouter } from "@/i18n/navigation";
import { formatMoney } from "@/lib/money";

/** How often an open, visible app checks for entries other members added. */
export const LIVE_INTERVAL_MS = 5_000;

/**
 * Live updates: while the app is visible it asks the server every few seconds
 * for expenses and income other members added (and notices sent to the
 * reader), shows who added what and
 * refreshes the page data. The browser never talks to Supabase directly
 * (sessions live in httpOnly cookies), so this polls a small API route
 * instead of opening a Realtime socket.
 */
export function LiveUpdates() {
  const t = useTranslations("live");
  const locale = useLocale();
  const router = useRouter();

  useEffect(() => {
    let cursor: string | null = null;
    let household: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlight = false;
    let stopped = false;
    const seen = new Set<string>();

    async function check() {
      if (inFlight || stopped || document.visibilityState !== "visible") return;
      inFlight = true;
      try {
        const url = cursor ? `/api/live?since=${encodeURIComponent(cursor)}` : "/api/live";
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as LiveResponse;
        // Switching households starts over from a fresh cursor.
        if (household !== data.householdId) {
          household = data.householdId;
          cursor = data.cursor;
          return;
        }
        cursor = data.cursor;
        const notices = (data.notices ?? []).filter((n) => !seen.has(n.id));
        notices.forEach((n) => seen.add(n.id));
        for (const n of notices) {
          toast(t("notice", { name: n.author ?? t("someone") }), {
            description: n.body.length > 140 ? `${n.body.slice(0, 139)}…` : n.body,
            duration: 10_000,
            action: { label: t("open"), onClick: () => router.push("/notices") },
          });
        }
        const fresh = data.entries.filter((e) => !seen.has(e.id));
        fresh.forEach((e) => seen.add(e.id));
        if (fresh.length === 0) {
          if (notices.length) router.refresh();
          return;
        }
        for (const e of fresh.slice(0, 3)) {
          const amount = `${e.type === "expense" ? "−" : "+"}${formatMoney(e.amountMinor, data.currency, locale)}`;
          const title = e.fromBank
            ? t(e.type === "expense" ? "bankExpense" : "bankIncome")
            : t(e.type === "expense" ? "expenseAdded" : "incomeAdded", { name: e.author ?? t("someone") });
          toast(title, {
            description: [e.description || e.category, amount].filter(Boolean).join(" · "),
          });
        }
        if (fresh.length > 3) toast(t("more", { count: fresh.length - 3 }));
        router.refresh();
      } catch {
        // Offline or a deploy in progress: try again on the next tick.
      } finally {
        inFlight = false;
      }
    }

    function schedule() {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        await check();
        if (!stopped) schedule();
      }, LIVE_INTERVAL_MS);
    }

    const onVisible = () => {
      if (document.visibilityState === "visible") void check().then(schedule);
    };

    void check().then(schedule);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [locale, router, t]);

  return null;
}
