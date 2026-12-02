import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { QuickEntryProvider } from "@/features/transactions/components/quick-entry/quick-entry-provider";
import type { QuickEntryData } from "@/features/transactions/components/quick-entry/types";
import { BottomNav } from "./bottom-nav";
import { LiveUpdates } from "./live-updates";
import { PullToRefresh } from "./pull-to-refresh";
import { Sidebar } from "./sidebar";

export function AppShell({ children, quickEntry }: { children: ReactNode; quickEntry: QuickEntryData }) {
  const t = useTranslations("nav");
  return (
    <QuickEntryProvider data={quickEntry}>
      <div className="flex min-h-dvh">
        <a
          href="#main"
          className="sr-only z-50 rounded-pill bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          {t("skipToContent")}
        </a>
        <PullToRefresh />
        <LiveUpdates />
        <Sidebar />
        <main
          id="main"
          tabIndex={-1}
          className="mx-auto flex w-full max-w-3xl min-w-0 flex-col gap-6 pt-[calc(var(--safe-top)+1.5rem)] px-safe pb-[calc(var(--bottom-nav-height)+var(--safe-bottom)+2rem)] outline-none md:px-8 md:pb-10"
        >
          {children}
        </main>
        <BottomNav />
      </div>
    </QuickEntryProvider>
  );
}
