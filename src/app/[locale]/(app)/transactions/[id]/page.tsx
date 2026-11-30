import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { listCategories } from "@/features/categories/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { AttachmentList } from "@/features/transactions/components/attachment-list";
import { SignedAmount } from "@/features/transactions/components/transaction-row";
import { TransactionEditor } from "@/features/transactions/components/transaction-editor";
import { TransactionHistory } from "@/features/transactions/components/transaction-history";
import { getTransaction, listTags } from "@/features/transactions/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/capabilities";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "transactions" });
  return { title: t("detailTitle") };
}

export default async function TransactionPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const locale = await initLocale(params);
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const t = await getTranslations("transactions");
  const tc = await getTranslations("common");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { all } = await getCurrentHousehold(user);
  const transaction = await getTransaction(user.claims, id);
  if (!transaction) notFound();
  const household = all.find((h) => h.id === transaction.householdId);
  if (!household) return redirect({ href: "/transactions", locale });

  const [accounts, categories, tags] = await Promise.all([
    listAccounts(user.claims, household.id),
    listCategories(user.claims, household.id),
    listTags(user.claims, household.id),
  ]);
  const canEdit =
    can(household.role, "transactions.edit_any") ||
    (transaction.createdBy === user.id && can(household.role, "transactions.edit_own"));
  // Offer usable accounts, plus the ones already on the transaction (even if archived).
  const usable = usableAccounts(accounts, user.id);
  const accountOptions = accounts
    .filter((a) => usable.includes(a) || a.id === transaction.accountId || a.id === transaction.toAccountId)
    .map(({ id: accountId, name }) => ({ id: accountId, name }));

  return (
    <>
      <PageHeader
        title={t("detailTitle")}
        description={t("createdBy", {
          name: transaction.createdByName ?? t("someone"),
          date: format.dateTime(new Date(transaction.createdAt), { dateStyle: "medium" }),
        })}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link href="/transactions">{tc("back")}</Link>
          </Button>
        }
      />
      <div className="text-center">
        <SignedAmount
          type={transaction.type}
          amountMinor={transaction.amountMinor}
          currency={household.currency}
          className="text-[40px] leading-none"
        />
      </div>
      <Card>
        <CardContent>
          <TransactionEditor
            transaction={transaction}
            accounts={accountOptions}
            categories={categories.map(({ id: categoryId, name, parentId, kind, archived }) => ({
              id: categoryId,
              name,
              parentId,
              kind,
              archived,
            }))}
            tagSuggestions={tags.map((g) => g.name)}
            currency={household.currency}
            canEdit={canEdit}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("attachments")}</CardTitle>
        </CardHeader>
        <CardContent>
          <AttachmentList
            transactionId={transaction.id}
            attachments={transaction.attachments}
            canEdit={canEdit && !transaction.deletedAt}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t("history")}</CardTitle>
        </CardHeader>
        <CardContent>
          <TransactionHistory events={transaction.events} />
        </CardContent>
      </Card>
    </>
  );
}
