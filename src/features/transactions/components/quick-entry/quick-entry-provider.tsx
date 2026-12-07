"use client";

import { useRouter as useNextRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { createTransaction, restoreTransaction } from "../../actions";
import { syncPending } from "../../offline-queue";
import { QuickEntrySheet } from "./quick-entry-sheet";
import type { QuickEntryData, QuickEntryLaunch } from "./types";

type QuickEntryContextValue = {
  open: (launch?: QuickEntryLaunch) => void;
  data: QuickEntryData;
  /** Shows the "deleted" toast with an undo button. */
  notifyDeleted: (id: string) => void;
};

const QuickEntryContext = createContext<QuickEntryContextValue | null>(null);

export function useQuickEntry() {
  return useContext(QuickEntryContext);
}

export function QuickEntryProvider({ data, children }: { data: QuickEntryData; children: ReactNode }) {
  const t = useTranslations("quickEntry");
  const tt = useTranslations("transactions");
  const errorMessage = useActionErrorMessage();
  const router = useRouter();
  const nextRouter = useNextRouter();
  const [open, setOpen] = useState(false);
  const [launch, setLaunch] = useState<QuickEntryLaunch>({});

  // Send entries saved offline whenever we are (back) online.
  const sync = useCallback(async () => {
    if (!navigator.onLine) return;
    const { sent, failed } = await syncPending((entry) => createTransaction(entry));
    if (sent > 0) {
      toast.success(t("synced", { count: sent }));
      router.refresh();
    }
    if (failed > 0) toast.error(t("syncFailed", { count: failed }));
  }, [router, t]);

  useEffect(() => {
    void sync();
    window.addEventListener("online", sync);
    return () => window.removeEventListener("online", sync);
  }, [sync]);

  // Lives in the app layout (not in the page that deletes) because the toast
  // outlives a navigation, and a server action can only be called from a route
  // whose module graph includes it.
  const notifyDeleted = useCallback(
    (id: string) => {
      toast(tt("deleted"), {
        action: {
          label: t("undo"),
          onClick: async () => {
            const restored = await restoreTransaction({ id }).catch(() => null);
            if (restored?.ok) {
              toast(tt("restored"));
              router.refresh();
            } else toast.error(restored ? errorMessage(restored.error) : errorMessage("unexpected"));
          },
        },
      });
    },
    [errorMessage, router, t, tt],
  );

  const openSheet = useCallback((next: QuickEntryLaunch = {}) => {
    setLaunch(next);
    setOpen(true);
  }, []);

  // Deep links for voice (ADR-057): `?voice=1` opens the sheet listening, `?text=padaria%2030` sends that text.
  // A Siri/Assistant shortcut or a home screen bookmark can open them.
  useEffect(() => {
    if (data.state !== "ready") return;
    const url = new URL(window.location.href);
    const text = url.searchParams.get("text")?.trim().slice(0, 400);
    const listen = url.searchParams.get("voice") === "1";
    if (!text && !listen) return;
    url.searchParams.delete("text");
    url.searchParams.delete("voice");
    // Through the router, so it does not put the old URL back; a reload must not run the command again.
    nextRouter.replace(`${url.pathname}${url.search}${url.hash}`, { scroll: false });
    // Opening from the deep link happens once, after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    openSheet(text ? { text } : { listen });
  }, [data.state, nextRouter, openSheet]);

  const value = useMemo(() => ({ open: openSheet, data, notifyDeleted }), [openSheet, data, notifyDeleted]);

  return (
    <QuickEntryContext.Provider value={value}>
      {children}
      {data.state === "ready" ? (
        <QuickEntrySheet open={open} onOpenChange={setOpen} data={data} launch={launch} />
      ) : null}
    </QuickEntryContext.Provider>
  );
}
