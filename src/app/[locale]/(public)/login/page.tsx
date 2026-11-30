import { Wallet } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { LoginForm } from "@/features/auth/components/login-form";
import { safeNextPath } from "@/features/auth/schemas";
import { APP_NAME } from "@/lib/config";
import { initLocale } from "@/i18n/server";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "metadata" });
  return { title: t("loginTitle") };
}

export default async function LoginPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  await initLocale(params);
  const t = await getTranslations("login");
  const next = safeNextPath((await searchParams).next);

  return (
    <>
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="flex size-16 items-center justify-center rounded-card bg-primary text-primary-foreground">
          <Wallet className="size-8" aria-hidden />
        </div>
        <span className="text-sm font-medium text-muted-foreground">{APP_NAME}</span>
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="text-muted-foreground">{next?.startsWith("/invite/") ? t("inviteNote") : t("subtitle")}</p>
      </div>
      <LoginForm next={next} />
    </>
  );
}
