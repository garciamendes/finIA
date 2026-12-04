import { ChevronLeft, ChevronRight, HandCoins, Home, PartyPopper, UserPlus, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import type * as React from "react";
import { getFormatter, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listAccounts } from "@/features/accounts/queries";
import { getCurrentHousehold, listMembers } from "@/features/households/queries";
import { splitOverview } from "@/features/splits/queries";
import { householdBills } from "@/features/wallet/queries";
import { billContributions, contributionStatus, householdWallet } from "@/features/wallet/wallet";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { addMonths, dayToDate, ISO_MONTH, monthEnd, monthStart, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

/** One color per member (in member order); shared accounts use slate. */
const MEMBER_COLORS = ["violet", "teal", "amber", "pink", "sky", "lime", "orange", "indigo"] as const;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "wallet" });
  return { title: t("title") };
}

export default async function WalletPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const locale = await initLocale(params);
  const { month: monthParam } = await searchParams;
  const t = await getTranslations("wallet");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });

  const today = todayIn(current.timezone);
  const thisMonth = monthStart(today);
  const month = monthParam && ISO_MONTH.test(monthParam) ? `${monthParam}-01` : thisMonth;
  const until = month === thisMonth ? today : monthEnd(month);
  const [accounts, members, period, splits] = await Promise.all([
    listAccounts(user.claims, current.id),
    listMembers(user.claims, current.id),
    month > thisMonth
      ? Promise.resolve({ bills: [], settlements: [] })
      : householdBills(user.claims, current.id, month, until),
    splitOverview(user.claims, current.id),
  ]);

  // You first, then the others in household order.
  const memberIds = [user.id, ...members.map((m) => m.userId).filter((id) => id !== user.id)];
  const color = (id: string) => MEMBER_COLORS[Math.max(0, memberIds.indexOf(id)) % MEMBER_COLORS.length]!;
  const realName = (id: string) => {
    const m = members.find((x) => x.userId === id);
    return m ? m.displayName || m.email : t("formerMember");
  };
  const nameOf = (id: string) => (id === user.id ? t("you") : realName(id));
  const fmt = (minor: number) => formatMoney(minor, current.currency, locale);
  const wallet = householdWallet(accounts, memberIds);
  const positiveTotal = wallet.buckets.reduce((sum, b) => sum + Math.max(0, b.balanceMinor), 0);
  const accountCount = (id: string | null) =>
    accounts.filter(
      (a) => !a.archived && (id ? a.ownerUserId === id && a.ownership === "personal" : a.ownership === "shared"),
    ).length;

  const sharers = memberIds.filter((id) => members.find((m) => m.userId === id)?.role !== "viewer");
  const bills = billContributions(period.bills, period.settlements, sharers);
  const monthLabel = format.dateTime(dayToDate(month), {
    month: "long",
    ...(month.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }),
    timeZone: "UTC",
  });
  const alone = members.length < 2;

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />

      <section
        aria-labelledby="wallet-total-heading"
        className="flex flex-col gap-4 rounded-card border bg-surface p-5 shadow-xs"
        data-testid="household-wallet"
      >
        <div className="flex flex-col gap-1">
          <h2 id="wallet-total-heading" className="text-sm text-muted-foreground">
            {alone ? t("totalAlone") : t("totalTogether", { count: memberIds.length })}
          </h2>
          <span
            className={cn(
              "text-[34px] leading-tight font-bold tracking-tight tabular-nums",
              wallet.totalMinor < 0 && "text-expense",
            )}
            data-testid="wallet-total"
          >
            {fmt(wallet.totalMinor)}
          </span>
        </div>
        {positiveTotal > 0 ? (
          <div
            className="flex h-3 gap-0.5 overflow-hidden rounded-pill bg-surface-muted"
            role="img"
            aria-label={wallet.buckets
              .map((b) => `${b.kind === "member" ? nameOf(b.userId) : t("shared")}: ${fmt(b.balanceMinor)}`)
              .join(", ")}
          >
            {wallet.buckets.map((b) =>
              b.balanceMinor > 0 ? (
                <div
                  key={b.kind === "member" ? b.userId : "shared"}
                  className="h-full"
                  style={{
                    width: `${(b.balanceMinor * 100) / positiveTotal}%`,
                    background: `var(--palette-${b.kind === "member" ? color(b.userId) : "slate"})`,
                  }}
                />
              ) : null,
            )}
          </div>
        ) : null}
        <ul className="flex flex-col gap-3">
          {wallet.buckets.map((b) => {
            const id = b.kind === "member" ? b.userId : null;
            const count = accountCount(id);
            return (
              <li key={id ?? "shared"} className="flex items-center gap-3" data-testid="wallet-bucket">
                <Avatar
                  color={id ? color(id) : "slate"}
                  label={id ? realName(id) : t("shared")}
                  icon={id ? undefined : Home}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{id ? nameOf(id) : t("shared")}</span>
                  <span className="text-xs text-muted-foreground">
                    {id ? t("personalAccounts", { count }) : t("sharedAccounts", { count })}
                  </span>
                </span>
                <span
                  className={cn("font-semibold whitespace-nowrap tabular-nums", b.balanceMinor < 0 && "text-expense")}
                >
                  {fmt(b.balanceMinor)}
                </span>
              </li>
            );
          })}
        </ul>
        {alone ? (
          <Button asChild variant="outline" size="sm" className="self-start">
            <Link href="/household">
              <UserPlus aria-hidden />
              {t("invite")}
            </Link>
          </Button>
        ) : null}
      </section>

      <Card data-testid="bills-by-member">
        <CardHeader className="gap-3">
          <nav className="flex items-center justify-between gap-2" aria-label={t("monthNav")}>
            <Button asChild variant="ghost" size="icon">
              <Link href={`/wallet?month=${addMonths(month, -1).slice(0, 7)}`} aria-label={t("previous")}>
                <ChevronLeft aria-hidden />
              </Link>
            </Button>
            <CardTitle className="text-center first-letter:uppercase">
              {t("billsTitle", { month: monthLabel })}
            </CardTitle>
            {month < thisMonth ? (
              <Button asChild variant="ghost" size="icon">
                <Link href={`/wallet?month=${addMonths(month, 1).slice(0, 7)}`} aria-label={t("next")}>
                  <ChevronRight aria-hidden />
                </Link>
              </Button>
            ) : (
              <span className="size-11" aria-hidden />
            )}
          </nav>
          <p className="text-center text-sm text-muted-foreground">
            {bills.totalMinor ? t("billsTotal", { amount: fmt(bills.totalMinor) }) : t("noBills")}
          </p>
        </CardHeader>
        {bills.totalMinor ? (
          <CardContent className="flex flex-col gap-5">
            <ul className="flex flex-col gap-4">
              {bills.members.map((c) => {
                const status = contributionStatus(c);
                const percent = c.shareMinor > 0 ? Math.round((Math.max(0, c.paidMinor) * 100) / c.shareMinor) : 0;
                return (
                  <li key={c.userId} className="flex flex-col gap-2" data-testid="bill-contribution">
                    <div className="flex items-center gap-3">
                      <Avatar color={color(c.userId)} label={realName(c.userId)} size="sm" />
                      <span className="min-w-0 flex-1 truncate font-medium">{nameOf(c.userId)}</span>
                      <StatusPill status={status}>
                        {status === "even"
                          ? t("statusEven")
                          : status === "ahead"
                            ? t("statusAhead", { amount: fmt(c.netMinor) })
                            : t("statusBehind", { amount: fmt(-c.netMinor) })}
                      </StatusPill>
                    </div>
                    <div
                      className="h-2 overflow-hidden rounded-pill bg-surface-muted"
                      role="meter"
                      aria-label={t("meterLabel", { name: nameOf(c.userId) })}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(100, percent)}
                    >
                      <div
                        className={cn("h-full rounded-pill", status === "behind" ? "bg-warning" : "bg-income")}
                        style={{ width: `${Math.min(100, percent)}%` }}
                      />
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {t("paidOf", { paid: fmt(Math.max(0, c.paidMinor)), share: fmt(c.shareMinor) })}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="text-xs text-muted-foreground">{t("billsHelp")}</p>
          </CardContent>
        ) : null}
      </Card>

      <Card data-testid="pending-debts">
        <CardHeader>
          <CardTitle>{t("debtsTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {splits.debts.length ? (
            <>
              <ul className="flex flex-col gap-2">
                {splits.debts.map((d) => (
                  <li key={`${d.fromUserId}:${d.toUserId}`} className="flex items-center gap-3 text-sm">
                    <Avatar color={color(d.fromUserId)} label={realName(d.fromUserId)} size="sm" />
                    <span className="min-w-0 flex-1">
                      {d.fromUserId === user.id
                        ? t("youOwe", { to: nameOf(d.toUserId) })
                        : d.toUserId === user.id
                          ? t("owesYou", { from: nameOf(d.fromUserId) })
                          : t("owes", { from: nameOf(d.fromUserId), to: nameOf(d.toUserId) })}
                    </span>
                    <span className="font-semibold whitespace-nowrap text-expense tabular-nums">
                      {fmt(d.amountMinor)}
                    </span>
                  </li>
                ))}
              </ul>
              <Button asChild variant="outline" size="sm" className="self-start">
                <Link href="/splits">
                  <HandCoins aria-hidden />
                  {t("settleUp")}
                </Link>
              </Button>
            </>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <PartyPopper className="size-4 text-income" aria-hidden />
              {t("noDebts")}
            </p>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function Avatar({
  color,
  label,
  size = "md",
  icon: Icon,
}: {
  color: string;
  label: string;
  size?: "sm" | "md";
  icon?: LucideIcon;
}) {
  return (
    <span
      aria-hidden
      style={{ "--tint": `var(--palette-${color})` } as React.CSSProperties}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-pill bg-[color-mix(in_oklab,var(--tint)_18%,transparent)] font-semibold text-[var(--tint)] uppercase",
        size === "md" ? "size-10 text-base" : "size-8 text-sm",
      )}
    >
      {Icon ? <Icon className={size === "md" ? "size-5" : "size-4"} /> : ([...label.trim()][0] ?? "?")}
    </span>
  );
}

function StatusPill({ status, children }: { status: "even" | "ahead" | "behind"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "rounded-pill px-2.5 py-1 text-xs font-medium whitespace-nowrap tabular-nums",
        status === "behind" ? "bg-warning/15 text-foreground" : "bg-income/15 text-income",
      )}
      data-testid="contribution-status"
      data-status={status}
    >
      {children}
    </span>
  );
}
