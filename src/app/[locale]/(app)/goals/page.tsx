import { PiggyBank } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { initLocale } from "@/i18n/server";

export default async function GoalsPage({ params }: { params: Promise<{ locale: string }> }) {
  await initLocale(params);
  const t = await getTranslations("goals");
  return (
    <>
      <PageHeader title={t("title")} />
      <EmptyState icon={PiggyBank} title={t("emptyTitle")} description={t("emptyDescription")} />
    </>
  );
}
