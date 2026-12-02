import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AiSwitch } from "@/features/ai/components/ai-settings";
import { UsageMeter } from "@/features/ai/components/usage-meter";
import { getCurrentHousehold } from "@/features/households/queries";
import { getMyProfile } from "@/features/profile/queries";
import { Link } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { aiConfigured, householdUsage } from "@/lib/ai/server";
import { requireUser } from "@/lib/auth/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "ai.settings" });
  return { title: t("title") };
}

export default async function AiSettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("ai.settings");
  const tc = await getTranslations("common");
  const user = await requireUser(locale);
  const [profile, { current }] = await Promise.all([getMyProfile(user.claims), getCurrentHousehold(user)]);
  const configured = aiConfigured();
  const usage = configured && current ? await householdUsage(current.id) : null;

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
        <CardContent className="flex flex-col gap-6">
          <AiSwitch enabled={profile?.aiEnabled ?? true} configured={configured} />
          {usage ? <UsageMeter usage={usage} /> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("privacyTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex list-disc flex-col gap-1.5 ps-5 text-sm">
            <li>{t("privacy.serverOnly")}</li>
            <li>{t("privacy.redacted")}</li>
            <li>{t("privacy.numbers")}</li>
            <li>{t("privacy.readOnly")}</li>
            <li>{t("privacy.private")}</li>
            <li>{t("privacy.cap")}</li>
          </ul>
        </CardContent>
      </Card>
    </>
  );
}
