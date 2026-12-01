import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { AccountForm } from "@/features/accounts/components/account-form";
import { listAccounts } from "@/features/accounts/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "accounts" });
  return { title: t("editTitle") };
}

export default async function AccountPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const locale = await initLocale(params);
  const { id } = await params;
  const t = await getTranslations("accounts");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const account = (await listAccounts(user.claims, current.id)).find((a) => a.id === id);
  if (!account) notFound();
  const canManage =
    account.ownership === "shared"
      ? can(current.role, "accounts.manage_shared")
      : account.ownerUserId === user.id && can(current.role, "accounts.create_personal");

  return (
    <>
      <PageHeader
        title={account.name}
        description={canManage ? undefined : t("readOnly")}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href={`/transactions?accountId=${account.id}`}>{t("viewTransactions")}</Link>
          </Button>
        }
      />
      {account.creditCard ? (
        <Button asChild variant="outline" className="self-start">
          <Link href={`/accounts/${account.id}/invoices`}>{t("viewInvoices")}</Link>
        </Button>
      ) : null}
      {canManage ? (
        <Card>
          <CardContent>
            <AccountForm
              householdId={current.id}
              account={account}
              currency={current.currency}
              ownershipOptions={[account.ownership]}
            />
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
