import { Fingerprint, Users, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { Button } from "@/components/ui/button";
import { getCurrentHousehold } from "@/features/households/queries";
import { getMyProfile } from "@/features/profile/queries";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth/session";
import { initLocale } from "@/i18n/server";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("home");
  const user = await requireUser(locale);
  const [profile, { current }] = await Promise.all([getMyProfile(user.claims), getCurrentHousehold(user)]);
  const name = profile?.displayName;

  if (!current) {
    return (
      <>
        <h1 className="text-xl font-semibold tracking-tight">{name ? t("greeting", { name }) : t("greetingNoName")}</h1>
        <EmptyState
          icon={Users}
          title={t("noHouseholdTitle")}
          description={t("noHouseholdDescription")}
          action={
            <Button asChild>
              <Link href="/households/new">{t("createHousehold")}</Link>
            </Button>
          }
        />
      </>
    );
  }

  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">{name ? t("greeting", { name }) : t("greetingNoName")}</h1>
      <EmptyState
        icon={Wallet}
        title={t("emptyTitle")}
        description={t("emptyDescription")}
        action={
          <>
            <Button asChild variant="outline">
              <Link href="/settings">{t("setupProfile")}</Link>
            </Button>
            <Button asChild>
              <Link href="/settings/security">
                <Fingerprint aria-hidden />
                {t("setupPasskey")}
              </Link>
            </Button>
          </>
        }
      />
    </>
  );
}
