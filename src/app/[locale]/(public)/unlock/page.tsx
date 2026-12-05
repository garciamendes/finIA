import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { safeNextPath } from "@/features/auth/schemas";
import { redirect } from "@/i18n/navigation";
import { getSessionState } from "@/lib/auth/session";
import { initLocale } from "@/i18n/server";
import { UnlockScreen } from "./unlock-screen";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "appLock" });
  return { title: t("lockedTitle") };
}

/** Face ID / Touch ID before the app opens on a device with the app lock on (ADR-050). */
export default async function UnlockPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  const locale = await initLocale(params);
  const next = safeNextPath((await searchParams).next) ?? "/";
  const state = await getSessionState();
  if (state.status === "signed_out") redirect({ href: "/login", locale });
  if (state.status === "second_step") redirect({ href: "/login/verify", locale });
  if (state.status === "signed_in") redirect({ href: next, locale });

  return (
    <div className="flex justify-center">
      <UnlockScreen next={next} />
    </div>
  );
}
