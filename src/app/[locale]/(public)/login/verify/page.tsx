import { ShieldCheck } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { SecondStepForm } from "@/features/auth/components/second-step-form";
import { safeNextPath } from "@/features/auth/schemas";
import { redirect } from "@/i18n/navigation";
import { getSessionState } from "@/lib/auth/session";
import { initLocale } from "@/i18n/server";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "mfa" });
  return { title: t("title") };
}

export default async function SecondStepPage({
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
  if (state.status === "signed_in" || state.status === "locked") redirect({ href: next, locale });
  const t = await getTranslations("mfa");

  return (
    <>
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex size-16 items-center justify-center rounded-card bg-primary text-primary-foreground">
          <ShieldCheck className="size-8" aria-hidden />
        </div>
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{t("subtitle")}</p>
      </div>
      <SecondStepForm next={next} />
    </>
  );
}
