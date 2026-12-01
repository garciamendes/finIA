import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { NotificationSettings } from "@/features/notifications/components/notification-settings";
import { getNotificationSettings } from "@/features/notifications/queries";
import { Link } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { serverEnv } from "@/lib/env.server";
import { pushConfigured } from "@/lib/push/send";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "notifications" });
  return { title: t("title") };
}

export default async function NotificationsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("notifications");
  const tc = await getTranslations("common");
  const user = await requireUser(locale);
  const { preferences } = await getNotificationSettings(user.claims);

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/settings">{tc("back")}</Link>
          </Button>
        }
      />
      <Card>
        <CardContent>
          <NotificationSettings
            publicKey={pushConfigured() ? (serverEnv().NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? null) : null}
            initialPreferences={preferences}
          />
        </CardContent>
      </Card>
    </>
  );
}
