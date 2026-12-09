import { Megaphone, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { getCurrentHousehold, listMembers } from "@/features/households/queries";
import { NoticeComposer } from "@/features/notices/components/notice-composer";
import { ReceivedNotices } from "@/features/notices/components/received-notices";
import { SentNotices } from "@/features/notices/components/sent-notices";
import { listReceivedNotices, listSentNotices } from "@/features/notices/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "notices" });
  return { title: t("title") };
}

export default async function NoticesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = await initLocale(params);
  const t = await getTranslations("notices");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });

  const [members, received, sent] = await Promise.all([
    listMembers(user.claims, current.id),
    listReceivedNotices(user.claims, current.id),
    listSentNotices(user.claims, current.id),
  ]);
  const others = members
    .filter((m) => m.userId !== user.id)
    .map((m) => ({ id: m.userId, name: m.displayName || m.email.split("@")[0]! }));
  const to = (await searchParams).to;
  const initialTo = typeof to === "string" ? to : undefined;
  const now = new Date().toISOString();

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {others.length ? (
        <NoticeComposer
          key={initialTo ?? ""}
          householdId={current.id}
          members={others}
          initialTo={initialTo}
          timeZone={current.timezone}
        />
      ) : (
        <EmptyState
          icon={UserPlus}
          title={t("aloneTitle")}
          description={t("aloneDescription")}
          action={
            <Button asChild>
              <Link href="/household">{t("invite")}</Link>
            </Button>
          }
        />
      )}
      <section className="flex flex-col gap-2" aria-labelledby="notices-received-heading">
        <h2 id="notices-received-heading" className="px-1 text-base font-semibold">
          {t("received")}
        </h2>
        {received.length ? (
          <ReceivedNotices householdId={current.id} notices={received} memberIds={others.map((m) => m.id)} now={now} />
        ) : (
          <p className="flex items-center gap-2 rounded-card border border-dashed bg-surface px-4 py-5 text-sm text-muted-foreground">
            <Megaphone className="size-4 shrink-0" aria-hidden />
            {t("noneReceived")}
          </p>
        )}
      </section>
      {sent.length ? (
        <section className="flex flex-col gap-2" aria-labelledby="notices-sent-heading">
          <h2 id="notices-sent-heading" className="px-1 text-base font-semibold">
            {t("sent")}
          </h2>
          <SentNotices notices={sent} now={now} timeZone={current.timezone} />
        </section>
      ) : null}
    </>
  );
}
