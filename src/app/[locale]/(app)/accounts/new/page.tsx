import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { AccountForm } from "@/features/accounts/components/account-form";
import { getCurrentHousehold } from "@/features/households/queries";
import { redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "accounts" });
  return { title: t("newTitle") };
}

export default async function NewAccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("accounts");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const ownershipOptions = [
    ...(can(current.role, "accounts.manage_shared") ? (["shared"] as const) : []),
    ...(can(current.role, "accounts.create_personal") ? (["personal"] as const) : []),
  ];
  if (ownershipOptions.length === 0) return redirect({ href: "/accounts", locale });

  return (
    <>
      <PageHeader title={t("newTitle")} />
      <Card>
        <CardContent>
          <AccountForm householdId={current.id} currency={current.currency} ownershipOptions={ownershipOptions} />
        </CardContent>
      </Card>
    </>
  );
}
