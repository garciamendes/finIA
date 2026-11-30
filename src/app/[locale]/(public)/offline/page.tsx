import { WifiOff } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { RetryButton } from "./retry-button";
import { initLocale } from "@/i18n/server";

// Precached by the service worker and shown when a navigation fails offline.
export const dynamic = "force-static";

export default async function OfflinePage({ params }: { params: Promise<{ locale: string }> }) {
  await initLocale(params);
  const t = await getTranslations("offline");
  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <div className="flex size-16 items-center justify-center rounded-pill bg-surface-muted">
        <WifiOff className="size-8 text-muted-foreground" aria-hidden />
      </div>
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <p className="text-muted-foreground">{t("description")}</p>
      <RetryButton label={t("retry")} />
    </div>
  );
}
