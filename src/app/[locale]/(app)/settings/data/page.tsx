import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ExportPanel } from "@/features/export/components/export-panel";
import { getCurrentHousehold } from "@/features/households/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { todayIn } from "@/lib/dates";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "export" });
  return { title: t("title") };
}

export default async function DataPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("export");
  const tc = await getTranslations("common");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description", { household: current.name })}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/settings">{tc("back")}</Link>
          </Button>
        }
      />
      <Card>
        <CardContent>
          <ExportPanel today={todayIn(current.timezone)} canBackup={can(current.role, "data.export")} />
        </CardContent>
      </Card>
    </>
  );
}
