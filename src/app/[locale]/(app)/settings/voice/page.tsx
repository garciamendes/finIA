import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { withRls } from "@/db/client";
import { voiceTokens } from "@/db/schema";
import { getCurrentHousehold } from "@/features/households/queries";
import { getMyProfile } from "@/features/profile/queries";
import { AssistantNameForm, VoiceKeyPanel } from "@/features/voice/components/voice-settings";
import { assistantName } from "@/features/voice/wake";
import { Link } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { aiStatus } from "@/lib/ai/server";
import { requireUser } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "voice" });
  return { title: t("title") };
}

const STEPS = ["one", "two", "three", "four", "ask", "five", "six"] as const;
const EXAMPLES = ["add", "set", "increase", "income"] as const;

export default async function VoiceSettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("voice");
  const tc = await getTranslations("common");
  const user = await requireUser(locale);
  const [profile, { current }] = await Promise.all([getMyProfile(user.claims), getCurrentHousehold(user)]);
  const name = assistantName(profile?.assistantName);
  const [ai, key] = current
    ? await Promise.all([
        aiStatus(user, current.id),
        withRls(user.claims, (tx) =>
          tx
            .select({ createdAt: voiceTokens.createdAt, lastUsedAt: voiceTokens.lastUsedAt })
            .from(voiceTokens)
            .where(and(eq(voiceTokens.householdId, current.id), eq(voiceTokens.userId, user.id)))
            .limit(1),
        ).then((rows) => rows[0] ?? null),
      ])
    : [null, null];
  const url = new URL("/api/voice", publicEnv().NEXT_PUBLIC_SITE_URL).toString();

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
      {ai && ai.status !== "ready" ? (
        <Alert>
          <AlertDescription>
            <Link href="/settings/ai" className="underline">
              {t("needsAi")}
            </Link>
          </AlertDescription>
        </Alert>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>{t("nameTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <AssistantNameForm name={name} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("examplesTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <ul className="flex list-disc flex-col gap-1.5 ps-5">
            {EXAMPLES.map((key) => (
              <li key={key}>{t(`examples.${key}`)}</li>
            ))}
          </ul>
          <p>
            <span className="font-medium">{t("inAppTitle")}: </span>
            {t("inAppBody")}
          </p>
        </CardContent>
      </Card>
      {current ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("siriTitle")}</CardTitle>
            <CardDescription>{t("siriIntro", { name })}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <VoiceKeyPanel
              url={url}
              createdAt={key?.createdAt.toISOString() ?? null}
              lastUsedAt={key?.lastUsedAt?.toISOString() ?? null}
            />
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-semibold">{t("stepsTitle")}</h3>
              <ol className="flex list-decimal flex-col gap-2 ps-5 text-sm">
                {STEPS.map((step) => (
                  <li key={step}>{t(`steps.${step}`, { name })}</li>
                ))}
              </ol>
            </div>
            <p className="text-sm">
              <span className="font-medium">{t("androidTitle")}: </span>
              {t("androidBody")}
            </p>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
