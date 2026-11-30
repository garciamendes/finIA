import { History } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { getCurrentHousehold, listAuditLog, type AuditRow } from "@/features/households/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { can, isRole } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "metadata" });
  return { title: t("activityTitle") };
}

const KNOWN_ACTIONS = [
  "household.created",
  "household.deleted",
  "invite.created",
  "invite.revoked",
  "invite.accepted",
  "member.role_changed",
  "member.removed",
  "member.left",
  "ownership.transferred",
  "data.exported",
] as const;
type KnownAction = (typeof KNOWN_ACTIONS)[number];

export default async function ActivityPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("activity");
  const tc = await getTranslations("common");
  const tr = await getTranslations("roles");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  if (!can(current.role, "audit.view")) return redirect({ href: "/household", locale });

  const rows = await listAuditLog(user.claims, current.id);
  const role = (value: unknown) => (isRole(value) ? tr(value) : String(value ?? ""));

  function describe(row: AuditRow) {
    const values = {
      actor: row.actorName ?? t("someone"),
      target: row.targetName ?? t("removedUser"),
      role: role(row.metadata.role),
      from: role(row.metadata.from),
      to: role(row.metadata.to),
      action: row.action,
    };
    const key: KnownAction | "unknown" = (KNOWN_ACTIONS as readonly string[]).includes(row.action)
      ? (row.action as KnownAction)
      : "unknown";
    // Each message uses a subset of these values; ICU ignores the rest.
    // Message keys use "_" because next-intl treats "." as nesting.
    return (t as unknown as (key: string, values: Record<string, string>) => string)(
      `actions.${key.replace(".", "_")}`,
      values,
    );
  }

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description", { name: current.name })}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/household">{tc("back")}</Link>
          </Button>
        }
      />
      {rows.length === 0 ? (
        <EmptyState icon={History} title={t("empty")} description={t("description", { name: current.name })} />
      ) : (
        <ol className="flex flex-col divide-y rounded-card border bg-surface" aria-label={t("title")}>
          {rows.map((row) => (
            <li key={row.id} className="flex flex-col gap-0.5 px-4 py-3" data-testid="audit-row">
              <span>{describe(row)}</span>
              <time className="text-sm text-muted-foreground" dateTime={row.createdAt.toISOString()}>
                {format.dateTime(row.createdAt, { dateStyle: "medium", timeStyle: "short" })}
              </time>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
