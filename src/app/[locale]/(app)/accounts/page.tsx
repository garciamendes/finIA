import { ChevronRight, Coins, Plus, Wallet } from "lucide-react";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ColorIcon } from "@/components/ui/color-dot";
import { ACCOUNT_ICONS } from "@/features/accounts/components/account-icon";
import { listAccounts, type AccountSummary } from "@/features/accounts/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";
import { cn } from "@/lib/utils";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "accounts" });
  return { title: t("title") };
}

export default async function AccountsPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = await initLocale(params);
  const t = await getTranslations("accounts");
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const accounts = await listAccounts(user.claims, current.id);
  const active = accounts.filter((a) => !a.archived);
  const archived = accounts.filter((a) => a.archived);
  const total = active.reduce((sum, a) => sum + a.balanceMinor, 0);
  const canCreate = can(current.role, "accounts.manage_shared") || can(current.role, "accounts.create_personal");
  const fmt = (minor: number) => formatMoney(minor, current.currency, locale);

  return (
    <>
      <PageHeader
        title={t("title")}
        description={active.length ? t("total", { amount: fmt(total) }) : undefined}
        action={
          canCreate ? (
            <Button asChild size="sm">
              <Link href="/accounts/new">
                <Plus aria-hidden />
                {t("new")}
              </Link>
            </Button>
          ) : null
        }
      />
      {active.length ? (
        <Link
          href="/wallet"
          className="flex min-h-11 items-center gap-2 self-start text-sm font-medium text-primary"
          data-testid="wallet-link"
        >
          <Coins className="size-4" aria-hidden />
          {t("householdWallet")}
        </Link>
      ) : null}
      {accounts.length === 0 ? (
        <EmptyState icon={Wallet} title={t("emptyTitle")} description={t("emptyDescription")} />
      ) : (
        <AccountList accounts={active} currency={current.currency} userId={user.id} />
      )}
      {archived.length ? (
        <details className="flex flex-col gap-2">
          <summary className="min-h-11 cursor-pointer px-1 py-2 text-sm font-medium text-muted-foreground">
            {t("archivedCount", { count: archived.length })}
          </summary>
          <AccountList accounts={archived} currency={current.currency} userId={user.id} />
        </details>
      ) : null}
    </>
  );
}

async function AccountList({
  accounts,
  currency,
  userId,
}: {
  accounts: AccountSummary[];
  currency: string;
  userId: string;
}) {
  const t = await getTranslations("accounts");
  const locale = await getLocale();
  return (
    <ul className="flex flex-col divide-y overflow-hidden rounded-card border bg-surface">
      {accounts.map((a) => (
        <li key={a.id}>
          <Link
            href={`/accounts/${a.id}`}
            className="flex min-h-16 items-center gap-3 px-4 py-2 hover:bg-surface-muted"
            data-testid="account-row"
          >
            <ColorIcon color={a.color} icon={ACCOUNT_ICONS[a.type]} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="line-clamp-2 font-medium break-words">{a.name}</span>
              <span className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
                {t(`types.${a.type}`)}
                {a.ownership === "personal" ? (
                  <Badge variant="outline">
                    {a.ownerUserId === userId ? t("personalMine") : t("personalOf", { name: a.ownerName ?? "?" })}
                  </Badge>
                ) : null}
              </span>
            </span>
            <span className="flex flex-col items-end">
              <span
                className={cn("font-semibold whitespace-nowrap tabular-nums", a.balanceMinor < 0 && "text-expense")}
              >
                {formatMoney(a.balanceMinor, currency, locale)}
              </span>
              {a.creditCard?.limitMinor ? (
                <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                  {t("available", {
                    amount: formatMoney(a.creditCard.limitMinor + Math.min(0, a.committedMinor), currency, locale),
                  })}
                </span>
              ) : null}
            </span>
            <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
