import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { listCategories } from "@/features/categories/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { ImportHistory } from "@/features/import/components/import-history";
import { ImportWizard } from "@/features/import/components/import-wizard";
import { aiStatus } from "@/lib/ai/server";
import { bankSyncConfigured } from "@/features/bank/crypto";
import { getMyBankConnection } from "@/features/bank/queries";
import { Link } from "@/i18n/navigation";
import { listImportBatches } from "@/features/import/queries";
import { redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { currencyDigits } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "import" });
  return { title: t("title") };
}

export default async function ImportPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("import");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  if (!can(current.role, "transactions.create")) return redirect({ href: "/transactions", locale });

  const [accounts, categories, batches, ai, bank] = await Promise.all([
    listAccounts(user.claims, current.id),
    listCategories(user.claims, current.id),
    listImportBatches(user.claims, current.id),
    aiStatus(user, current.id),
    getMyBankConnection(user.claims, current.id),
  ]);
  const bankLinked = new Set(bank?.links.map((l) => l.accountId) ?? []);
  const active = categories.filter((c) => !c.archived);
  const byId = new Map(active.map((c) => [c.id, c]));
  const options = active
    .map((c) => ({
      id: c.id,
      kind: c.kind,
      label: c.parentId && byId.get(c.parentId) ? `${byId.get(c.parentId)!.name} › ${c.name}` : c.name,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Card>
        <CardContent>
          <ImportWizard
            householdId={current.id}
            currency={current.currency}
            digits={currencyDigits(current.currency)}
            accounts={usableAccounts(accounts, user.id).map((a) => ({
              id: a.id,
              name: a.name,
              isCard: a.type === "credit_card",
              bankLinked: bankLinked.has(a.id),
            }))}
            categories={options}
            ai={ai.status === "ready"}
          />
          {bankSyncConfigured() && bankLinked.size === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              {t.rich("bankSetup", {
                link: (chunks) => (
                  <Link className="underline" href="/settings/bank">
                    {chunks}
                  </Link>
                ),
              })}
            </p>
          ) : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("historyTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ImportHistory
            batches={batches.map((b) => ({ ...b, mine: b.createdBy === user.id }))}
            canUndo={can(current.role, "transactions.edit_any")}
          />
        </CardContent>
      </Card>
    </>
  );
}
