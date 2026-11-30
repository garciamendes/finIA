import { ChevronRight, History, Plus } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DangerZone } from "@/features/households/components/danger-zone";
import { HouseholdForm } from "@/features/households/components/household-form";
import { HouseholdSwitcher } from "@/features/households/components/household-switcher";
import { InviteSection } from "@/features/households/components/invite-section";
import { MemberList } from "@/features/households/components/member-list";
import { getCurrentHousehold, listInvites, listMembers } from "@/features/households/queries";
import { listTimeZones } from "@/features/households/time-zones";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "metadata" });
  return { title: t("householdTitle") };
}

export default async function HouseholdPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("household");
  const user = await requireUser(locale);
  const { current, all } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });

  const role = current.role;
  const [members, invites] = await Promise.all([
    listMembers(user.claims, current.id),
    can(role, "members.invite") ? listInvites(user.claims, current.id) : Promise.resolve([]),
  ]);
  const others = members
    .filter((m) => m.userId !== user.id)
    .map((m) => ({ userId: m.userId, name: m.displayName || m.email }));

  return (
    <>
      <PageHeader
        title={current.name}
        description={t("membersCount", { count: members.length })}
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/households/new">
              <Plus aria-hidden />
              {t("addAnother")}
            </Link>
          </Button>
        }
      />
      <HouseholdSwitcher current={current.id} households={all} />

      <Card>
        <CardHeader>
          <CardTitle>{t("details")}</CardTitle>
          {can(role, "household.update") ? null : <CardDescription>{t("detailsReadOnly")}</CardDescription>}
        </CardHeader>
        <CardContent>
          <HouseholdForm
            key={current.id}
            householdId={current.id}
            readOnly={!can(role, "household.update")}
            defaults={{ name: current.name, currency: current.currency, timezone: current.timezone }}
            timeZones={listTimeZones(current.timezone)}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("members")}</CardTitle>
        </CardHeader>
        <CardContent>
          <MemberList
            householdId={current.id}
            myUserId={user.id}
            myRole={role}
            members={members.map((m) => ({ ...m, joinedAt: m.joinedAt.toISOString() }))}
          />
        </CardContent>
      </Card>

      {can(role, "members.invite") ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("invites")}</CardTitle>
            <CardDescription>{t("invitesDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <InviteSection
              householdId={current.id}
              invites={invites.map((i) => ({
                ...i,
                createdAt: i.createdAt.toISOString(),
                expiresAt: i.expiresAt.toISOString(),
                usedAt: i.usedAt?.toISOString() ?? null,
              }))}
            />
          </CardContent>
        </Card>
      ) : null}

      {can(role, "audit.view") ? (
        <Link
          href="/household/activity"
          className="flex min-h-16 items-center gap-3 rounded-card border bg-surface px-4 py-3 hover:bg-surface-muted"
        >
          <History className="size-5 text-muted-foreground" aria-hidden />
          <span className="flex flex-1 flex-col">
            <span className="font-medium">{t("activity")}</span>
            <span className="text-sm text-muted-foreground">{t("activityDescription")}</span>
          </span>
          <ChevronRight className="size-5 text-muted-foreground" aria-hidden />
        </Link>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("dangerZone")}</CardTitle>
        </CardHeader>
        <CardContent>
          <DangerZone
            household={{ id: current.id, name: current.name }}
            myRole={role}
            otherMembers={others}
            ownerCount={members.filter((m) => m.role === "owner").length}
          />
        </CardContent>
      </Card>
    </>
  );
}
