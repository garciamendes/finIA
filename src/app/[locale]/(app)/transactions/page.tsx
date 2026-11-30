import { ReceiptText } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { initLocale } from "@/i18n/server";

export default async function TransactionsPage({ params }: { params: Promise<{ locale: string }> }) {
  await initLocale(params);
  const t = await getTranslations("transactions");
  return (
    <>
      <PageHeader title={t("title")} />
      <EmptyState icon={ReceiptText} title={t("emptyTitle")} description={t("emptyDescription")} />
    </>
  );
}
