import { Fingerprint, Users, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { Button } from "@/components/ui/button";
import { listAccounts } from "@/features/accounts/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { PendingList } from "@/features/transactions/components/pending-list";
import { TransactionRow } from "@/features/transactions/components/transaction-row";
import { listTransactions } from "@/features/transactions/queries";
import { getMyProfile } from "@/features/profile/queries";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/auth/session";
import { initLocale } from "@/i18n/server";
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

  const [accounts, recent] = await Promise.all([
    listAccounts(user.claims, current.id),
    listTransactions(user.claims, current.id, {}, null, 5),
  ]);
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
