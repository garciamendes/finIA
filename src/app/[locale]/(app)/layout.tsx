import type { ReactNode } from "react";
import { AppShell } from "@/components/layout/app-shell";
import { ThemeSync } from "@/components/providers/theme-sync";
import { getMyProfile } from "@/features/profile/queries";
import { loadQuickEntryData } from "@/features/transactions/quick-entry-data";
import { requireUser } from "@/lib/auth/session";
import { initLocale } from "@/i18n/server";

// Every page in this group reads the session: always render per request.
export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const locale = await initLocale(params);
  const user = await requireUser(locale);
  const [profile, quickEntry] = await Promise.all([getMyProfile(user.claims), loadQuickEntryData(user)]);

  return (
    <AppShell quickEntry={quickEntry}>
      {profile ? <ThemeSync theme={profile.theme} /> : null}
      {children}
    </AppShell>
  );
}
