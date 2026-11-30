import { CircleAlert, MailOpen } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { AcceptInvite } from "@/features/households/components/accept-invite";
import { previewInvite } from "@/features/households/queries";
import { Link } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "metadata" });
  return { title: t("inviteTitle") };
}

export default async function InvitePage({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const locale = await initLocale(params);
  const { token } = await params;
  const t = await getTranslations("invite");
  const tr = await getTranslations("roles");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const invite = await previewInvite(user.claims, token);
  const name = invite.householdName ?? "";

  if (invite.status === "valid" && invite.role) {
    return (
      <Card className="mx-auto w-full max-w-md">
        <CardHeader>
          <div className="mb-2 flex size-12 items-center justify-center rounded-pill bg-primary/10 text-primary">
            <MailOpen className="size-6" aria-hidden />
          </div>
          <h1 className="text-lg leading-tight font-semibold">{t("heading", { name })}</h1>
          <CardDescription>
            {t("description", { inviter: invite.invitedBy ?? "?", role: tr(invite.role) })}{" "}
            {invite.expiresAt
              ? t("expires", { date: format.dateTime(invite.expiresAt, { dateStyle: "medium" }) })
              : null}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">{tr(`${invite.role}Description`)}</p>
          <AcceptInvite token={token} householdName={name} />
        </CardContent>
      </Card>
    );
  }

  const status = invite.status === "valid" ? "not_found" : invite.status;
  return (
    <Card className="mx-auto w-full max-w-md" data-testid="invite-status" data-status={status}>
      <CardHeader>
        <div className="mb-2 flex size-12 items-center justify-center rounded-pill bg-surface-muted text-muted-foreground">
          <CircleAlert className="size-6" aria-hidden />
        </div>
        <h1 className="text-lg leading-tight font-semibold">{t(`statusTitle.${status}`, { name })}</h1>
        <CardDescription>{t(`statusDescription.${status}`)}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          {status === "already_member" ? (
            <Link href="/household">{t("goHousehold")}</Link>
          ) : (
            <Link href="/">{t("goHome")}</Link>
          )}
        </Button>
      </CardContent>
    </Card>
  );
}
