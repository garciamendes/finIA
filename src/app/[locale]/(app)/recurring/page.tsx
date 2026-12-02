import { CalendarClock, Lock, Plus } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ColorIcon } from "@/components/ui/color-dot";
import { categoryIcon } from "@/features/categories/icons";
import { getCurrentHousehold } from "@/features/households/queries";
import { UpcomingList } from "@/features/recurring/components/upcoming-list";
import { listRules, upcomingBills } from "@/features/recurring/queries";
import { SignedAmount } from "@/features/transactions/components/transaction-row";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { dayToDate, todayIn } from "@/lib/dates";
import { can } from "@/lib/permissions/capabilities";
import { repeatKey } from "@/features/recurring/schedule";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "recurring" });
  return { title: t("title") };
}

export default async function RecurringPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("recurring");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const today = todayIn(current.timezone);
  const [rules, bills] = await Promise.all([
    listRules(user.claims, current.id),
    upcomingBills(user.claims, current.id, today, 30),
  ]);
  const canCreate = can(current.role, "recurring.manage");

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        action={
          canCreate ? (
            <Button asChild size="sm">
              <Link href="/recurring/new">
                <Plus aria-hidden />
                {t("new")}
              </Link>
            </Button>
          ) : null
        }
      />
      <section aria-labelledby="upcoming-heading" className="flex flex-col gap-3">
        <h2 id="upcoming-heading" className="text-lg font-semibold">
          {t("upcoming")}
        </h2>
        {bills.length ? (
          <UpcomingList bills={bills} currency={current.currency} today={today} />
        ) : (
          <p className="text-sm text-muted-foreground">{t("noUpcoming")}</p>
        )}
      </section>
      <section aria-labelledby="rules-heading" className="flex flex-col gap-3">
        <h2 id="rules-heading" className="text-lg font-semibold">
          {t("rules")}
        </h2>
        {rules.length ? (
          <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface">
            {rules.map((rule) => (
              <li key={rule.id}>
                <Link
                  href={`/recurring/${rule.id}`}
                  className="flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-ring"
                >
                  {rule.category ? (
                    <ColorIcon color={rule.category.color} icon={categoryIcon(rule.category.icon)} />
                  ) : (
                    <ColorIcon color="slate" icon={CalendarClock} />
                  )}
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5 truncate font-medium">
                      {rule.description ?? rule.category?.name ?? t("untitled")}
                      {rule.isPrivate ? <Lock className="size-3.5 shrink-0" aria-label={t("private")} /> : null}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {t(`every.${repeatKey(rule)}`, {
                        count: rule.intervalCount,
                        day: Number(rule.startOn.slice(8, 10)),
                      })}
                      {" · "}
                      {rule.paused
                        ? t("pausedLabel")
                        : rule.nextOn
                          ? t("nextOn", {
                              date: format.dateTime(dayToDate(rule.nextOn), {
                                day: "numeric",
                                month: "short",
                                timeZone: "UTC",
                              }),
                            })
                          : t("ended")}
                    </span>
                  </span>
                  {rule.lastError ? <Badge variant="expense">{t("needsAttention")}</Badge> : null}
                  {rule.paused && !rule.lastError ? <Badge variant="outline">{t("pausedLabel")}</Badge> : null}
                  <SignedAmount type={rule.type} amountMinor={rule.amountMinor} currency={current.currency} />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        )}
      </section>
    </>
  );
}
