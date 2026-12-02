import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { AiStatus } from "@/lib/ai/server";

/** Why AI is not available right now (the app keeps working without it). */
export async function AiStatusNotice({ status }: { status: AiStatus }) {
  if (status === "ready") return null;
  const t = await getTranslations("ai.status");
  return (
    <p className="rounded-card border bg-surface px-4 py-3 text-sm" data-testid="ai-status">
      {t(status)}{" "}
      {status === "off" ? (
        <Link href="/settings/ai" className="font-medium text-primary underline-offset-4 hover:underline">
          {t("turnOn")}
        </Link>
      ) : null}
    </p>
  );
}
