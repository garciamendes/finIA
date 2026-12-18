import { Bell, ChevronRight, Database, Download, Landmark, Mic, ScrollText, ShieldCheck, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PreferencesForm } from "@/features/profile/components/preferences-form";
import { ProfileForm } from "@/features/profile/components/profile-form";
import { getMyProfile } from "@/features/profile/queries";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth/session";
import { initLocale } from "@/i18n/server";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "metadata" });
  return { title: t("settingsTitle") };
}

export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("settings");
  const user = await requireUser(locale);
  const profile = await getMyProfile(user.claims);

  return (
    <>
      <PageHeader title={t("title")} />
      <Card>
        <CardHeader>
          <CardTitle>{t("profile")}</CardTitle>
          <CardDescription>{t("profileDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm displayName={profile?.displayName ?? null} email={profile?.email ?? user.email ?? ""} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("preferences")}</CardTitle>
        </CardHeader>
        <CardContent>
          <PreferencesForm theme={profile?.theme ?? "system"} />
        </CardContent>
      </Card>
      <ul className="flex flex-col divide-y rounded-card border bg-surface">
        {[
          {
            href: "/settings/security" as const,
            title: t("security"),
            description: t("securityDescription"),
            icon: ShieldCheck,
          },
          {
            href: "/settings/activity" as const,
            title: t("activityLog"),
            description: t("activityLogDescription"),
            icon: ScrollText,
          },
          {
            href: "/settings/notifications" as const,
            title: t("notifications"),
            description: t("notificationsDescription"),
            icon: Bell,
          },
          { href: "/settings/ai" as const, title: t("ai"), description: t("aiDescription"), icon: Sparkles },
          { href: "/settings/voice" as const, title: t("voice"), description: t("voiceDescription"), icon: Mic },
          { href: "/settings/bank" as const, title: t("bank"), description: t("bankDescription"), icon: Landmark },
          { href: "/settings/data" as const, title: t("data"), description: t("dataDescription"), icon: Database },
          { href: "/install" as const, title: t("install"), description: t("installDescription"), icon: Download },
        ].map(({ href, title, description, icon: Icon }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-16 items-center gap-3 px-4 py-3 hover:bg-surface-muted">
              <Icon className="size-5 text-muted-foreground" aria-hidden />
              <span className="flex flex-1 flex-col">
                <span className="font-medium">{title}</span>
                <span className="text-sm text-muted-foreground">{description}</span>
              </span>
              <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
