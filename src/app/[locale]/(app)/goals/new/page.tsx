import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { listAccounts } from "@/features/accounts/queries";
import { GoalForm } from "@/features/goals/components/goal-form";
import { getCurrentHousehold } from "@/features/households/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { todayIn } from "@/lib/dates";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "goals" });
  return { title: t("newTitle") };
}

export default async function NewGoalPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("goals");
  const tc = await getTranslations("common");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  if (!can(current.role, "goals.manage")) return redirect({ href: "/goals", locale });
  const accounts = await listAccounts(user.claims, current.id);

  return (
    <>
      <PageHeader
        title={t("newTitle")}
        description={t("newDescription")}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/goals">{tc("back")}</Link>
          </Button>
        }
      />
      <Card>
        <CardContent>
          <GoalForm
            householdId={current.id}
            accounts={accounts
              .filter((a) => !a.archived && a.type !== "credit_card")
              .map(({ id, name }) => ({ id, name }))}
            currency={current.currency}
            today={todayIn(current.timezone)}
          />
        </CardContent>
      </Card>
    </>
  );
}
