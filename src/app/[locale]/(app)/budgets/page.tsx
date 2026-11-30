import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BudgetList } from "@/features/budgets/components/budget-list";
import { monthBudgets } from "@/features/budgets/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { addMonths, dayToDate, ISO_MONTH, monthStart, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "budgets" });
  return { title: t("title") };
}

export default async function BudgetsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const locale = await initLocale(params);
  const { month: monthParam } = await searchParams;
  const t = await getTranslations("budgets");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });
  const thisMonth = monthStart(todayIn(current.timezone));
  const month = monthParam && ISO_MONTH.test(monthParam) ? `${monthParam}-01` : thisMonth;
  const lines = await monthBudgets(user.claims, current.id, month);
  const budgeted = lines.filter((l) => l.budgetMinor !== null);
  const totalBudget = budgeted.reduce((s, l) => s + (l.budgetMinor ?? 0), 0);
  const totalSpent = budgeted.reduce((s, l) => s + l.spentMinor, 0);
  const canManage = can(current.role, "budgets.manage");
  const fmt = (minor: number) => formatMoney(minor, current.currency, locale);
  // Categories with a budget first, then the ones with spending.
  const sorted = [...lines].sort(
    (a, b) => Number(b.budgetMinor !== null) - Number(a.budgetMinor !== null) || b.spentMinor - a.spentMinor,
  );

  return (
    <>
      <PageHeader title={t("title")} description={canManage ? t("description") : t("readOnly")} />
      <nav className="flex items-center justify-between gap-2" aria-label={t("monthNav")}>
        <Button asChild variant="ghost" size="icon">
          <Link href={`/budgets?month=${addMonths(month, -1).slice(0, 7)}`} aria-label={t("previous")}>
            <ChevronLeft aria-hidden />
          </Link>
        </Button>
        <h2 className="text-lg font-semibold first-letter:uppercase">
          {format.dateTime(dayToDate(month), { month: "long", year: "numeric", timeZone: "UTC" })}
        </h2>
        <Button asChild variant="ghost" size="icon">
          <Link href={`/budgets?month=${addMonths(month, 1).slice(0, 7)}`} aria-label={t("next")}>
            <ChevronRight aria-hidden />
          </Link>
        </Button>
      </nav>
      {budgeted.length ? (
        <Card>
          <CardContent className="flex justify-between gap-3 text-sm">
            <span className="text-muted-foreground">{t("totalLabel")}</span>
            <span className="font-medium tabular-nums">
              {t("spentOf", { spent: fmt(totalSpent), budget: fmt(totalBudget) })}
            </span>
          </CardContent>
        </Card>
      ) : null}
      {month !== thisMonth && canManage ? <p className="text-sm text-muted-foreground">{t("carryHint")}</p> : null}
      <BudgetList
        lines={sorted}
        householdId={current.id}
        month={month}
        currency={current.currency}
        canManage={canManage}
      />
    </>
  );
}
