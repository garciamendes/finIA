"use client";

import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { useActionErrorMessage } from "@/features/auth/use-action-error";
import { createTransaction, restoreTransaction } from "../../actions";
import { syncPending } from "../../offline-queue";
import { QuickEntrySheet } from "./quick-entry-sheet";
import type { QuickEntryData } from "./types";

type QuickEntryContextValue = {
  open: () => void;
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
  const [open, setOpen] = useState(false);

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

  const value = useMemo(() => ({ open: () => setOpen(true), data, notifyDeleted }), [data, notifyDeleted]);

  return (
    <QuickEntryContext.Provider value={value}>
      {children}
      {data.state === "ready" ? <QuickEntrySheet open={open} onOpenChange={setOpen} data={data} /> : null}
    </QuickEntryContext.Provider>
  );
}
