import { getTranslations } from "next-intl/server";
import { InstallGuide } from "@/features/pwa/install-guide";
import { initLocale } from "@/i18n/server";

export default async function InstallPage({ params }: { params: Promise<{ locale: string }> }) {
  await initLocale(params);
  const t = await getTranslations("install");
  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("description")}</p>
      </div>
      <InstallGuide />
    </>
  );
}
