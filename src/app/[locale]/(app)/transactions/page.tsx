import { FileUp, ReceiptText, SearchX } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { listAccounts } from "@/features/accounts/queries";
import { listCategories } from "@/features/categories/queries";
import { memberOptions } from "@/features/households/members";
import { getCurrentHousehold } from "@/features/households/queries";
import { PendingList } from "@/features/transactions/components/pending-list";
import { TransactionFiltersBar } from "@/features/transactions/components/transaction-filters";
import { TransactionList } from "@/features/transactions/components/transaction-list";
import { UpcomingTransactions } from "@/features/transactions/components/upcoming-list";
import { listTags, listTransactions, listUpcomingTransactions } from "@/features/transactions/queries";
import { activeFilterCount, parseFilters } from "@/features/transactions/schemas";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "transactions" });
  return { title: t("title") };
}

export default async function TransactionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = await initLocale(params);
  const t = await getTranslations("transactions");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });

  const filters = parseFilters(await searchParams);
  const filtered = activeFilterCount(filters) > 0 || !!filters.q;
  const [page, upcoming, accounts, categories, members, tags] = await Promise.all([
    listTransactions(user.claims, current.id, filters),
    filtered ? Promise.resolve([]) : listUpcomingTransactions(user.claims, current.id),
    listAccounts(user.claims, current.id),
    listCategories(user.claims, current.id),
    memberOptions(user, current.id),
    listTags(user.claims, current.id),
  ]);

  return (
    <>
      <PageHeader
        title={t("title")}
        action={
          can(current.role, "transactions.create") ? (
            <Button asChild variant="outline" size="sm">
              <Link href="/import">
                <FileUp aria-hidden />
                {t("import")}
              </Link>
            </Button>
          ) : null
        }
      />
      <TransactionFiltersBar
        filters={filters}
        currency={current.currency}
        options={{
          accounts: accounts.map(({ id, name }) => ({ id, name })),
          categories: categories.map(({ id, name, parentId, kind }) => ({ id, name, parentId, kind })),
          members,
          tags,
        }}
      />
      {filtered ? null : <PendingList householdId={current.id} currency={current.currency} />}
      <UpcomingTransactions items={upcoming} currency={current.currency} />
      {page.items.length === 0 && upcoming.length > 0 ? null : page.items.length === 0 ? (
        filtered ? (
          <EmptyState icon={SearchX} title={t("noResultsTitle")} description={t("noResultsDescription")} />
        ) : (
          <EmptyState icon={ReceiptText} title={t("emptyTitle")} description={t("emptyDescription")} />
        )
      ) : (
        <TransactionList
          key={JSON.stringify(filters)}
          householdId={current.id}
          currency={current.currency}
          filters={filters}
          initial={page}
        />
      )}
    </>
  );
}
