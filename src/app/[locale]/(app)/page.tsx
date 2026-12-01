import { AlertTriangle, Fingerprint, Users, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { Button } from "@/components/ui/button";
import { listAccounts } from "@/features/accounts/queries";
import { monthBudgets } from "@/features/budgets/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { UpcomingList } from "@/features/recurring/components/upcoming-list";
import { upcomingBills } from "@/features/recurring/queries";
import { PendingList } from "@/features/transactions/components/pending-list";
import { TransactionRow } from "@/features/transactions/components/transaction-row";
import { listTransactions } from "@/features/transactions/queries";
import { getMyProfile } from "@/features/profile/queries";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth/session";
import { initLocale } from "@/i18n/server";
import { monthStart, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

export default async function HomePage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("home");
  const user = await requireUser(locale);
  const [profile, { current }] = await Promise.all([getMyProfile(user.claims), getCurrentHousehold(user)]);
  const name = profile?.displayName;

  if (!current) {
    return (
      <>
        <h1 className="text-xl font-semibold tracking-tight">{name ? t("greeting", { name }) : t("greetingNoName")}</h1>
        <EmptyState
          icon={Users}
          title={t("noHouseholdTitle")}
          description={t("noHouseholdDescription")}
          action={
            <Button asChild>
              <Link href="/households/new">{t("createHousehold")}</Link>
            </Button>
          }
        />
      </>
    );
  }

  const today = todayIn(current.timezone);
  const [accounts, recent, bills, budgets] = await Promise.all([
    listAccounts(user.claims, current.id),
    listTransactions(user.claims, current.id, {}, null, 5),
    upcomingBills(user.claims, current.id, today, 7),
    monthBudgets(user.claims, current.id, monthStart(today)),
  ]);
  const budgetWarnings = budgets.filter((b) => b.budgetMinor !== null && b.level !== "ok");
  const total = accounts.filter((a) => !a.archived).reduce((sum, a) => sum + a.balanceMinor, 0);

  return (
    <>
      <h1 className="text-xl font-semibold tracking-tight">{name ? t("greeting", { name }) : t("greetingNoName")}</h1>
      <Link href="/accounts" className="flex flex-col gap-1 rounded-card border bg-surface p-5 hover:bg-surface-muted">
        <span className="text-sm text-muted-foreground">{t("totalBalance", { household: current.name })}</span>
        <span
          className={cn("text-[28px] leading-tight font-semibold tabular-nums", total < 0 && "text-expense")}
          data-testid="total-balance"
        >
          {formatMoney(total, current.currency, locale)}
        </span>
      </Link>
      <PendingList householdId={current.id} currency={current.currency} />
      {budgetWarnings.length ? (
        <Link
          href="/budgets"
          className="flex items-start gap-3 rounded-card border border-warning/50 bg-warning/10 p-4 hover:bg-warning/15"
        >
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" aria-hidden />
          <span className="flex flex-col gap-0.5 text-sm">
            <span className="font-medium">{t("budgetWarningTitle", { count: budgetWarnings.length })}</span>
            <span className="text-muted-foreground">
              {budgetWarnings.map((b) => t("budgetWarningItem", { category: b.name, percent: b.percent })).join(" · ")}
            </span>
          </span>
        </Link>
      ) : null}
      {bills.length ? (
        <section className="flex flex-col gap-2" aria-labelledby="upcoming-heading">
          <div className="flex items-center justify-between px-1">
            <h2 id="upcoming-heading" className="text-sm font-medium text-muted-foreground">
              {t("upcoming")}
            </h2>
            <Link href="/recurring" className="text-sm font-medium text-primary">
              {t("seeAll")}
            </Link>
          </div>
          <UpcomingList bills={bills.slice(0, 5)} currency={current.currency} today={today} />
        </section>
      ) : null}
      {recent.items.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title={t("emptyTitle")}
          description={t("emptyDescription")}
          action={
            <Button asChild variant="outline">
              <Link href="/settings/security">
                <Fingerprint aria-hidden />
                {t("setupPasskey")}
              </Link>
            </Button>
          }
        />
      ) : (
        <section className="flex flex-col gap-2" aria-labelledby="recent-heading">
          <div className="flex items-center justify-between px-1">
            <h2 id="recent-heading" className="text-sm font-medium text-muted-foreground">
              {t("recent")}
            </h2>
            <Link href="/transactions" className="text-sm font-medium text-primary">
              {t("seeAll")}
            </Link>
          </div>
          <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface">
            {recent.items.map((item) => (
              <TransactionRow key={item.id} item={item} currency={current.currency} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
