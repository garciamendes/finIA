import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { HouseholdForm } from "@/features/households/components/household-form";
import { listTimeZones } from "@/features/households/time-zones";
import { initLocale } from "@/i18n/server";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "metadata" });
  return { title: t("newHouseholdTitle") };
}

const DEFAULT_TIMEZONE = "America/Sao_Paulo";

export default async function NewHouseholdPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("household");

  return (
    <>
      <PageHeader title={t("newTitle")} description={t("newDescription")} />
      <Card>
        <CardContent>
          <HouseholdForm
            defaults={{ name: "", currency: locale === "pt-BR" ? "BRL" : "USD", timezone: DEFAULT_TIMEZONE }}
            timeZones={listTimeZones(DEFAULT_TIMEZONE)}
          />
        </CardContent>
      </Card>
    </>
  );
}
