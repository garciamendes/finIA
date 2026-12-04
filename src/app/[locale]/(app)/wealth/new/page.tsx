import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { getCurrentHousehold } from "@/features/households/queries";
import { InvestmentForm } from "@/features/wealth/components/investment-form";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { todayIn } from "@/lib/dates";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "wealth" });
  return { title: t("newTitle") };
}

export default async function NewInvestmentPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("wealth");
  const tc = await getTranslations("common");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const ownershipOptions = [
    ...(can(current.role, "accounts.manage_shared") ? (["shared"] as const) : []),
    ...(can(current.role, "accounts.create_personal") ? (["personal"] as const) : []),
  ];
  if (ownershipOptions.length === 0) return redirect({ href: "/wealth", locale });

  return (
    <>
      <PageHeader
        title={t("newTitle")}
        description={t("newDescription")}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/wealth">{tc("back")}</Link>
          </Button>
        }
      />
      <Card>
        <CardContent>
          <InvestmentForm
            householdId={current.id}
            currency={current.currency}
            today={todayIn(current.timezone)}
            ownershipOptions={ownershipOptions}
          />
        </CardContent>
      </Card>
    </>
  );
}
