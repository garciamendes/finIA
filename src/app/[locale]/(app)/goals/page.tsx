import { PiggyBank, Plus } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { GoalCard } from "@/features/goals/components/goal-card";
import { listGoals } from "@/features/goals/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { formatMoney } from "@/lib/money";
import { todayIn } from "@/lib/dates";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "goals" });
  return { title: t("title") };
}

export default async function GoalsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("goals");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const goals = await listGoals(user.claims, current.id, todayIn(current.timezone));
  const canManage = can(current.role, "goals.manage");
  const open = goals.filter((g) => !g.archived);
  const archived = goals.filter((g) => g.archived);
  const saved = open.reduce((s, g) => s + Math.max(0, g.savedMinor), 0);
  const newButton = canManage ? (
    <Button asChild size="sm">
      <Link href="/goals/new">
        <Plus aria-hidden />
        {t("new")}
      </Link>
    </Button>
  ) : null;

  return (
    <>
      <PageHeader
        title={t("title")}
        description={
          open.length ? t("totalSaved", { amount: formatMoney(saved, current.currency, locale) }) : undefined
        }
        action={newButton}
      />
      {open.length === 0 ? (
        <EmptyState
          icon={PiggyBank}
          title={t("emptyTitle")}
          description={canManage ? t("emptyDescription") : t("emptyMember")}
          action={newButton}
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {open.map((g) => (
            <GoalCard key={g.id} goal={g} currency={current.currency} locale={locale} />
          ))}
        </div>
      )}
      {archived.length ? (
        <details className="flex flex-col gap-3">
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-muted-foreground">
            {t("archivedCount", { count: archived.length })}
          </summary>
          <div className="grid gap-3 md:grid-cols-2">
            {archived.map((g) => (
              <GoalCard key={g.id} goal={g} currency={current.currency} locale={locale} />
            ))}
          </div>
        </details>
      ) : null}
    </>
  );
}
