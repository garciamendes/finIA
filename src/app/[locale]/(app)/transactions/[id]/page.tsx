import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Badge, badgeVariants } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { listCategories } from "@/features/categories/queries";
import { memberOptions } from "@/features/households/members";
import { getCurrentHousehold } from "@/features/households/queries";
import { AttachmentList } from "@/features/transactions/components/attachment-list";
import { PaymentStatus } from "@/features/transactions/components/payment-status";
import { ReceiptStatus, ReceivedStatus } from "@/features/transactions/components/receipt-status";
import { SignedAmount } from "@/features/transactions/components/transaction-row";
import { TransactionEditor } from "@/features/transactions/components/transaction-editor";
import { TransactionHistory } from "@/features/transactions/components/transaction-history";
import { getTransaction, listTags } from "@/features/transactions/queries";
import { ConvertToTab } from "@/features/tabs/components/convert-to-tab";
import { TabCard } from "@/features/tabs/components/tab-card";
import { getTab } from "@/features/tabs/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { dayToDate, todayIn } from "@/lib/dates";
import { currencyDigits } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";
import { cn } from "@/lib/utils";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "transactions" });
  return { title: t("detailTitle") };
}

export default async function TransactionPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ receive?: string; pay?: string }>;
}) {
  const locale = await initLocale(params);
  const { id } = await params;
  const { receive, pay } = await searchParams;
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

  const [accounts, categories, tags, members, tab] = await Promise.all([
    listAccounts(user.claims, household.id),
    listCategories(user.claims, household.id),
    listTags(user.claims, household.id),
    memberOptions(user, household.id),
    getTab(user.claims, transaction.id),
  ]);
  const canEdit =
    can(household.role, "transactions.edit_any") ||
    (transaction.createdBy === user.id && can(household.role, "transactions.edit_own"));
  // Offer usable accounts, plus the ones already on the transaction (even if archived).
  const usable = usableAccounts(accounts, user.id);
  const accountOptions = accounts
    .filter((a) => usable.includes(a) || a.id === transaction.accountId || a.id === transaction.toAccountId)
    .map(({ id: accountId, name }) => ({ id: accountId, name }));
  // "Mark as paid" is for bills: expenses not on a credit card (those are paid through the card bill).
  const entryAccount = accounts.find((a) => a.id === transaction.accountId);
  const showPayment = transaction.type === "expense" && !transaction.deletedAt && entryAccount?.type !== "credit_card";
  const today = todayIn(household.timezone);
  // Running tab (ADR-057): purchases noted on an expense, paid in one go.
  const canBeTab =
    transaction.type === "expense" &&
    !transaction.deletedAt &&
    !transaction.paidOn &&
    !transaction.splitMode &&
    !transaction.installment;
  const payAccounts = accounts
    .filter((a) => a.type !== "credit_card" && (usable.includes(a) || a.id === transaction.accountId))
    .map(({ id: accountId, name, balanceMinor }) => ({ id: accountId, name, balanceMinor }));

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
        <div className="mt-3 flex flex-wrap justify-center gap-2">
          {transaction.isPrivate ? <Badge variant="outline">{t("badgePrivate")}</Badge> : null}
          {transaction.installment ? (
            <Link className={cn(badgeVariants({ variant: "outline" }), "min-h-8")} href="/installments">
              {t("badgeInstallment", {
                number: transaction.installment.number,
                count: transaction.installment.count,
                total: format.number(transaction.installment.totalMinor / 10 ** currencyDigits(household.currency), {
                  style: "currency",
                  currency: household.currency,
                }),
              })}
            </Link>
          ) : null}
          {transaction.recurringRuleId ? (
            <Link className={cn(badgeVariants(), "min-h-8")} href={`/recurring/${transaction.recurringRuleId}`}>
              {t("badgeRecurring")}
            </Link>
          ) : null}
          {transaction.invoiceMonth ? (
            <Link
              className={cn(badgeVariants(), "min-h-8")}
              href={`/accounts/${transaction.toAccountId && !transaction.categoryId && transaction.type === "transfer" ? transaction.toAccountId : transaction.accountId}/invoices?month=${transaction.invoiceMonth.slice(0, 7)}`}
            >
              {t("badgeInvoice", {
                month: format.dateTime(dayToDate(transaction.invoiceMonth), {
                  month: "short",
                  year: "numeric",
                  timeZone: "UTC",
                }),
              })}
            </Link>
          ) : null}
        </div>
      </div>
      {transaction.type === "income" && transaction.awaitingReceipt && !transaction.deletedAt ? (
        <Card className="border-warning/50">
          <CardContent>
            <ReceiptStatus
              entry={transaction}
              accounts={payAccounts}
              currency={household.currency}
              today={today}
              canEdit={canEdit}
              autoOpen={receive === "1" && canEdit && transaction.occurredOn <= today}
            />
          </CardContent>
        </Card>
      ) : transaction.type === "income" && !transaction.deletedAt && canEdit ? (
        <Card>
          <CardContent>
            <ReceivedStatus id={transaction.id} />
          </CardContent>
        </Card>
      ) : null}
      {showPayment ? (
        <Card>
          <CardContent>
            <PaymentStatus
              entry={transaction}
              accounts={payAccounts}
              currency={household.currency}
              today={today}
              canEdit={canEdit}
              amountEditable={!tab}
              autoOpen={pay === "1" && canEdit && !transaction.paidOn}
            />
          </CardContent>
        </Card>
      ) : null}
      {tab ? (
        <Card>
          <CardContent>
            <TabCard
              tab={tab}
              currency={household.currency}
              today={today}
              canEdit={canEdit}
              payAccounts={payAccounts}
              variant="entry"
              initiallyOpen
            />
          </CardContent>
        </Card>
      ) : canBeTab && canEdit ? (
        <Card>
          <CardContent>
            <ConvertToTab transactionId={transaction.id} today={today} />
          </CardContent>
        </Card>
      ) : null}
      <Card>
        <CardContent>
          <TransactionEditor
            // Remount after "mark as paid" moves the date or account, so a later save never sends stale values.
            key={`${transaction.occurredOn}:${transaction.accountId}:${transaction.paidOn ?? ""}:${transaction.amountMinor}:${tab ? "tab" : ""}:${transaction.awaitingReceipt}`}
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
            isTab={tab !== null}
            members={members}
            userId={user.id}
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
