import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { listCategories } from "@/features/categories/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { RuleForm } from "@/features/recurring/components/rule-form";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { todayIn } from "@/lib/dates";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "recurring" });
  return { title: t("newTitle") };
}

export default async function NewRulePage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("recurring");
  const tc = await getTranslations("common");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  if (!can(current.role, "recurring.manage")) return redirect({ href: "/recurring", locale });
  const [accounts, categories] = await Promise.all([
    listAccounts(user.claims, current.id),
    listCategories(user.claims, current.id),
  ]);

  return (
    <>
      <PageHeader
        title={t("newTitle")}
        description={t("newDescription")}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/recurring">{tc("back")}</Link>
          </Button>
        }
      />
      <Card>
        <CardContent>
          <RuleForm
            householdId={current.id}
            accounts={usableAccounts(accounts, user.id).map(({ id, name }) => ({ id, name }))}
            categories={categories
              .filter((c) => !c.archived)
              .map(({ id, name, parentId, kind }) => ({ id, name, parentId, kind }))}
            currency={current.currency}
            today={todayIn(current.timezone)}
            canSetPrivate
          />
        </CardContent>
      </Card>
    </>
  );
}
