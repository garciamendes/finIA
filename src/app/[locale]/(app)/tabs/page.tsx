import { NotebookPen } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { listCategories } from "@/features/categories/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { NewTabButton } from "@/features/tabs/components/new-tab-button";
import { TabCard } from "@/features/tabs/components/tab-card";
import { listTabs, type Tab } from "@/features/tabs/queries";
import { redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { addDays, addMonths, monthEnd, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "tabs" });
  return { title: t("title") };
}

/** Paid tabs stay listed this long, with "Start next month's". */
const PAID_DAYS = 45;

export default async function TabsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("tabs");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });

  const today = todayIn(current.timezone);
  const [{ open, paid }, accounts, categories] = await Promise.all([
    listTabs(user.claims, current.id, addDays(today, -PAID_DAYS)),
    listAccounts(user.claims, current.id),
    listCategories(user.claims, current.id),
  ]);
  const canCreate = can(current.role, "transactions.create");
  const canEdit = (tab: Tab) =>
    can(current.role, "transactions.edit_any") ||
    (tab.createdBy === user.id && can(current.role, "transactions.edit_own"));
  const usable = usableAccounts(accounts, user.id);
  const accountOptions = usable.map(({ id, name }) => ({ id, name }));
  const payAccounts = usable
    .filter((a) => a.type !== "credit_card")
    .map(({ id, name, balanceMinor }) => ({ id, name, balanceMinor }));
  const categoryOptions = categories
    .filter((c) => c.kind === "expense" && !c.archived)
    .map(({ id, name, parentId }) => ({ id, name, parentId }));
  const openTotal = open.reduce((sum, tab) => sum + tab.totalMinor, 0);
  // A paid tab offers "Start next month's" unless one with the same name is already open.
  const openNames = new Set(open.map((tab) => tab.name?.toLocaleLowerCase()));
  const newTab = canCreate ? (
    <NewTabButton
      householdId={current.id}
      accounts={accountOptions}
      categories={categoryOptions}
      currency={current.currency}
      today={today}
    />
  ) : null;

  if (open.length === 0 && paid.length === 0) {
    return (
      <>
        <PageHeader title={t("title")} description={t("description")} />
        <EmptyState icon={NotebookPen} title={t("emptyTitle")} description={t("emptyDescription")} action={newTab} />
      </>
    );
  }

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} action={open.length ? newTab : null} />
      {open.length ? (
        <>
          {open.length > 1 ? (
            <p className="px-1 text-sm text-muted-foreground" data-testid="tabs-open-total">
              {t("openTotal", { count: open.length, amount: formatMoney(openTotal, current.currency, locale) })}
            </p>
          ) : null}
          {open.map((tab) => (
            <TabCard
              key={tab.id}
              tab={tab}
              currency={current.currency}
              today={today}
              canEdit={canEdit(tab)}
              payAccounts={payAccounts}
              initiallyOpen={open.length === 1}
            />
          ))}
        </>
      ) : (
        <div className="flex flex-col items-start gap-3 rounded-card border bg-surface p-4 shadow-xs">
          <p className="text-sm text-muted-foreground">{t("noneOpen")}</p>
          {newTab}
        </div>
      )}
      {paid.length ? (
        <section className="flex flex-col gap-3" aria-labelledby="tabs-paid-heading">
          <h2 id="tabs-paid-heading" className="px-1 text-base font-semibold">
            {t("paidHeading")}
          </h2>
          {paid.map((tab) => (
            <div key={tab.id} className="flex flex-col gap-3">
              <TabCard
                tab={tab}
                currency={current.currency}
                today={today}
                canEdit={canEdit(tab)}
                payAccounts={payAccounts}
              />
              {canCreate && tab.name && !openNames.has(tab.name.toLocaleLowerCase()) ? (
                <div className="-mt-1 flex justify-end">
                  <NewTabButton
                    householdId={current.id}
                    accounts={accountOptions}
                    categories={categoryOptions}
                    currency={current.currency}
                    today={today}
                    variant="outline"
                    prefill={{
                      name: tab.name,
                      accountId: tab.account.id,
                      categoryId: tab.category?.id ?? null,
                      dueOn: nextDue(tab.dueOn, today),
                    }}
                  />
                </div>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}
    </>
  );
}

/** Same day of the month as the last tab, in the first month whose day has not passed; month end stays month end. */
function nextDue(lastDue: string, today: string): string {
  const wasMonthEnd = lastDue === monthEnd(lastDue);
  let due = lastDue;
  while (due < today) {
    const next = addMonths(due, 1);
    due = wasMonthEnd ? monthEnd(next) : next;
  }
  return due === lastDue ? (wasMonthEnd ? monthEnd(addMonths(due, 1)) : addMonths(due, 1)) : due;
}
