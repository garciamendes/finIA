import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PasskeyList } from "@/features/auth/components/passkey-list";
import { SignOutButton } from "@/features/auth/components/sign-out-button";
import { TotpSettings } from "@/features/auth/components/totp-settings";
import { hasVerifiedTotp, remainingRecoveryCodes } from "@/lib/auth/mfa";
import { listPasskeys } from "@/lib/auth/passkeys";
import { requireUser } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { initLocale } from "@/i18n/server";

export default async function SecurityPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const user = await requireUser(locale);
  const t = await getTranslations("security");
  const tm = await getTranslations("mfa");
  const supabase = await createSupabaseServerClient();
  const [passkeys, totpEnabled, recoveryLeft] = await Promise.all([
    listPasskeys(supabase),
    hasVerifiedTotp(user.id),
    remainingRecoveryCodes(user.id),
  ]);

  return (
    <>
      <PageHeader title={t("title")} />
      <Card>
        <CardHeader>
          <CardTitle>{t("passkeys")}</CardTitle>
          <CardDescription>{t("passkeysDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <PasskeyList passkeys={passkeys.ok ? passkeys.data : []} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{tm("cardTitle")}</CardTitle>
          <CardDescription>{tm("cardDescription")}</CardDescription>
        </CardHeader>
        <CardContent>
          <TotpSettings enabled={totpEnabled} recoveryLeft={recoveryLeft} />
        </CardContent>
      </Card>
      <Card>
        <CardDescription>{t("signOutDescription")}</CardDescription>
        <SignOutButton />
      </Card>
    </>
  );
}
