import { ScrollText, ShieldAlert } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EVENT_CATEGORIES, listEvents, type EventCategoryFilter, type EventRow } from "@/features/audit/queries";
import { Link } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { cn } from "@/lib/utils";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "events" });
  return { title: t("title") };
}

/** Audit trail (ADR-066): what happened, who did it, when; sensitive values are never shown, only flagged. */
export default async function ActivityLogPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ c?: string }>;
}) {
  const locale = await initLocale(params);
  const user = await requireUser(locale);
  const t = await getTranslations("events");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const requested = (await searchParams).c;
  const category = (EVENT_CATEGORIES as readonly string[]).includes(requested ?? "")
    ? (requested as EventCategoryFilter)
    : null;
  const rows = await listEvents(user.claims, { category });
  const translate = t as unknown as { has: (key: string) => boolean } & ((
    key: string,
    values?: Record<string, string>,
  ) => string);

  function describe(row: EventRow): string {
    // Message keys cannot contain dots (next-intl).
    const key = `actions.${row.action.replaceAll(".", "_")}`;
    if (translate.has(key)) return translate(key);
    if (row.category === "data") {
      const [table = "", verb = ""] = row.action.split(".");
      const what = translate.has(`tables.${table}`) ? translate(`tables.${table}`) : table;
      const did = translate.has(`verbs.${verb}`) ? translate(`verbs.${verb}`) : verb;
      return translate("dataChange", { what, did });
    }
    return row.action;
  }

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/settings">{tc("back")}</Link>
          </Button>
        }
      />
      <nav className="flex flex-wrap gap-2" aria-label={t("filter")}>
        {[null, ...EVENT_CATEGORIES].map((c) => (
          <Link
            key={c ?? "all"}
            href={c ? { pathname: "/settings/activity", query: { c } } : "/settings/activity"}
            aria-current={c === category ? "page" : undefined}
            className={cn(
              "rounded-pill border px-3 py-1 text-sm",
              c === category ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground",
            )}
          >
            {translate(`categories.${c ?? "all"}`)}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState icon={ScrollText} title={t("empty")} description={t("description")} />
      ) : (
        <ol className="flex flex-col divide-y rounded-card border bg-surface" aria-label={t("title")}>
          {rows.map((row) => (
            <li key={row.id} className="flex flex-col gap-1 px-4 py-3" data-testid="event-row">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{describe(row)}</span>
                {row.outcome !== "success" ? (
                  <Badge variant="expense">{translate(`outcomes.${row.outcome}`)}</Badge>
                ) : null}
                {row.sensitive ? (
                  <Badge variant="warning" title={row.sensitiveFields.join(", ")} data-testid="event-sensitive">
                    <ShieldAlert className="size-3" aria-hidden />
                    {t("sensitive")}
                  </Badge>
                ) : null}
              </div>
              <span className="text-sm text-muted-foreground">
                {[
                  format.dateTime(row.occurredAt, { dateStyle: "medium", timeStyle: "medium" }),
                  row.actorId ? (row.actorName ?? t("someone")) : t("system"),
                  translate(`categories.${row.category}`),
                  row.ip,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {row.sensitive && row.sensitiveFields.length > 0 ? (
                <span className="text-xs text-muted-foreground">
                  {t("sensitiveFields", { fields: row.sensitiveFields.join(", ") })}
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}
