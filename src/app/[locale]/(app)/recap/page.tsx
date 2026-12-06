import { Sparkles } from "lucide-react";
import type { ReactNode } from "react";
import type { Metadata } from "next";
import { getFormatter, getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/layout/empty-state";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { categoryIcon } from "@/features/categories/icons";
import { getCurrentHousehold } from "@/features/households/queries";
import { RecapStories, type RecapTone } from "@/features/recap/components/recap-stories";
import { firstEntryYear, loadRecap } from "@/features/recap/queries";
import { defaultRecapYear, type Recap } from "@/features/recap/recap";
import { Link, redirect } from "@/i18n/navigation";
import { initLocale } from "@/i18n/server";
import { requireUser } from "@/lib/auth/session";
import { dayToDate, todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";

/** Year links offered above the cards (most recent first). */
const MAX_YEARS = 4;

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale as "en", namespace: "recap" });
  return { title: t("title"), description: t("description") };
}

export default async function RecapPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const locale = await initLocale(params);
  const t = await getTranslations("recap");
  const format = await getFormatter();
  const user = await requireUser(locale);
  const { current } = await getCurrentHousehold(user);
  if (!current) return redirect({ href: "/households/new", locale });

  const today = todayIn(current.timezone);
  const thisYear = Number(today.slice(0, 4));
  const firstYear = (await firstEntryYear(user.claims, current.id)) ?? defaultRecapYear(today);
  const asked = Number((await searchParams).year);
  const year =
    Number.isInteger(asked) && asked >= Math.min(firstYear, thisYear) && asked <= thisYear
      ? asked
      : defaultRecapYear(today);
  const years = Array.from({ length: thisYear - Math.min(firstYear, thisYear) + 1 }, (_, i) => thisYear - i).slice(
    0,
    MAX_YEARS,
  );

  const recap = await loadRecap(user.claims, current, year, today);
  const money = (minor: number) => formatMoney(minor, current.currency, locale);
  const monthName = (day: string) => format.dateTime(dayToDate(day), { month: "long", timeZone: "UTC" });
  const dayName = (day: string) => format.dateTime(dayToDate(day), { day: "numeric", month: "long", timeZone: "UTC" });

  return (
    <>
      <PageHeader
        title={t("title")}
        action={
          years.length > 1 ? (
            <nav aria-label={t("years")} className="flex gap-1.5">
              {years.map((y) => (
                <Link
                  key={y}
                  href={{ pathname: "/recap", query: { year: y } }}
                  aria-current={y === year ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center rounded-pill border px-3.5 text-sm font-medium tabular-nums",
                    y === year
                      ? "border-primary bg-primary text-primary-foreground"
                      : "bg-surface hover:bg-surface-muted",
                  )}
                >
                  {y}
                </Link>
              ))}
            </nav>
          ) : undefined
        }
      />
      {recap.hasData ? (
        <RecapStories
          slides={await slides(recap, { money, monthName, dayName, until: dayName(recap.to) })}
          celebrateEnd={recap.savedMinor > 0}
          labels={{
            region: t("region", { year }),
            slide: t.raw("slideOf") as string,
            previous: t("previous"),
            next: t("next"),
            again: t("again"),
            goTo: t("goTo"),
          }}
        />
      ) : (
        <EmptyState
          icon={Sparkles}
          title={t("emptyTitle", { year })}
          description={t("emptyDescription")}
          action={
            <Button asChild>
              <Link href="/transactions">{t("emptyAction")}</Link>
            </Button>
          }
        />
      )}
    </>
  );
}

type Fmt = {
  money: (minor: number) => string;
  monthName: (day: string) => string;
  dayName: (day: string) => string;
  until: string;
};

const Kicker = ({ children }: { children: ReactNode }) => (
  <p className="text-xs font-semibold tracking-[0.18em] text-white/75 uppercase">{children}</p>
);
const Big = ({ children, className }: { children: ReactNode; className?: string }) => (
  <p className={cn("text-[clamp(34px,11vw,52px)] leading-[1.05] font-extrabold tracking-tight", className)}>
    {children}
  </p>
);

async function slides(r: Recap, f: Fmt): Promise<Array<{ id: string; tone: RecapTone; content: ReactNode }>> {
  const t = await getTranslations("recap");
  const te = await getTranslations("engagement");
  const out: Array<{ id: string; tone: RecapTone; content: ReactNode }> = [];
  const maxMonth = Math.max(1, ...r.months.map((m) => m.expenseMinor));
  const unlocked = r.achievements.filter((a) => a.unlocked);

  out.push({
    id: "intro",
    tone: "indigo",
    content: (
      <>
        <Kicker>{t("introKicker")}</Kicker>
        <p aria-hidden className="text-[clamp(88px,30vw,140px)] leading-none font-black tracking-tighter">
          {r.year}
        </p>
        <p className="text-xl font-semibold text-balance">{t("introTitle")}</p>
        <p className="text-white/85">
          {t("introEntries", { count: r.entries })}
          {r.running ? ` ${t("introUntil", { date: f.until })}` : ""}
        </p>
        <p className="mt-auto text-sm text-white/70">{t("introHint")} →</p>
      </>
    ),
  });

  const saved = r.savedMinor >= 0;
  out.push({
    id: "money",
    tone: "emerald",
    content: (
      <>
        <Kicker>{t("moneyKicker")}</Kicker>
        <div className="flex flex-col gap-2">
          <p className="text-lg font-semibold">{saved ? t("savedTitle") : t("shortTitle")}</p>
          <Big className="tabular-nums">{f.money(Math.abs(r.savedMinor))}</Big>
          <p className="text-pretty text-white/85">
            {saved
              ? r.savingsRate !== null
                ? t("savedRate", { rate: r.savingsRate })
                : t("savedNoIncome")
              : t("shortBody")}
          </p>
        </div>
        <dl className="mt-auto flex flex-col gap-3">
          {[
            { label: t("moneyIn"), minor: r.incomeMinor },
            { label: t("moneyOut"), minor: r.expenseMinor },
          ].map((row) => (
            <div key={row.label} className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-sm text-white/80">{row.label}</dt>
                <dd className="text-lg font-bold tabular-nums">{f.money(row.minor)}</dd>
              </div>
              <span aria-hidden className="h-2.5 overflow-hidden rounded-pill bg-white/15">
                <span
                  className="block h-full rounded-pill bg-white/85"
                  style={{ width: `${Math.max(2, (row.minor / Math.max(1, r.incomeMinor, r.expenseMinor)) * 100)}%` }}
                />
              </span>
            </div>
          ))}
        </dl>
      </>
    ),
  });

  const [top, ...rest] = r.topCategories;
  if (top) {
    const TopIcon = categoryIcon(top.icon);
    out.push({
      id: "categories",
      tone: "fuchsia",
      content: (
        <>
          <Kicker>{t("categoriesKicker")}</Kicker>
          <div className="flex flex-col gap-2">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-white/15" aria-hidden>
              <TopIcon className="size-7" />
            </span>
            <p className="text-lg font-semibold">{t("topCategory")}</p>
            <Big className="break-words">{top.name ?? t("uncategorized")}</Big>
            <p className="text-white/85 tabular-nums">
              {t("topCategoryBody", { amount: f.money(top.spentMinor), share: top.share })}
            </p>
          </div>
          {rest.length ? (
            <ol className="mt-auto flex flex-col gap-2.5" start={2}>
              {rest.map((c, i) => (
                <li key={c.id ?? "none"} className="flex flex-col gap-1">
                  <span className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="truncate font-medium">
                      {i + 2}. {c.name ?? t("uncategorized")}
                    </span>
                    <span className="shrink-0 text-white/80 tabular-nums">{f.money(c.spentMinor)}</span>
                  </span>
                  <span aria-hidden className="h-1.5 overflow-hidden rounded-pill bg-white/15">
                    <span
                      className="block h-full rounded-pill bg-white/80"
                      style={{ width: `${Math.max(4, (c.spentMinor / top.spentMinor) * 100)}%` }}
                    />
                  </span>
                </li>
              ))}
            </ol>
          ) : null}
        </>
      ),
    });
  }

  if (r.priciestMonth) {
    const priciest = r.priciestMonth;
    out.push({
      id: "months",
      tone: "sky",
      content: (
        <>
          <Kicker>{t("monthsKicker")}</Kicker>
          <div className="flex flex-col gap-1">
            <p className="text-lg font-semibold">{t("priciestMonth")}</p>
            <Big className="first-letter:uppercase">{f.monthName(priciest.month)}</Big>
            <p className="text-white/85 tabular-nums">
              {t("priciestBody", { amount: f.money(priciest.expenseMinor) })}
            </p>
          </div>
          <ul className="flex h-32 items-end gap-1.5" aria-label={t("monthsChart")}>
            {r.months.map((m) => (
              <li key={m.month} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                <span className="sr-only">
                  {f.monthName(m.month)}: {f.money(m.expenseMinor)}
                </span>
                <span
                  aria-hidden
                  className={cn("w-full rounded-t-md", m.month === priciest.month ? "bg-white" : "bg-white/35")}
                  style={{ height: `${Math.max(3, (m.expenseMinor / maxMonth) * 100)}%` }}
                />
                <span aria-hidden className="text-[10px] text-white/75 uppercase">
                  {f.monthName(m.month).slice(0, 1)}
                </span>
              </li>
            ))}
          </ul>
          {r.bestMonth ? (
            <p className="mt-auto rounded-2xl bg-white/12 p-3 text-pretty">
              <span aria-hidden>🌟 </span>
              {t("bestMonth", { month: f.monthName(r.bestMonth.month), amount: f.money(r.bestMonth.netMinor) })}
            </p>
          ) : null}
        </>
      ),
    });
  }

  if (r.biggestExpense || r.noSpendDays > 0) {
    out.push({
      id: "moments",
      tone: "rose",
      content: (
        <>
          <Kicker>{t("momentsKicker")}</Kicker>
          {r.biggestExpense ? (
            <div className="flex flex-col gap-1">
              <p className="text-lg font-semibold">{t("biggestExpense")}</p>
              <Big className="tabular-nums">{f.money(r.biggestExpense.amountMinor)}</Big>
              <p className="text-white/85">
                {t("biggestExpenseBody", {
                  what: r.biggestExpense.description || r.biggestExpense.category || t("uncategorized"),
                  date: f.dayName(r.biggestExpense.day),
                })}
              </p>
            </div>
          ) : null}
          <dl className="mt-auto flex flex-col gap-3">
            {r.noSpendDays > 0 ? (
              <div className="flex items-center gap-3 rounded-2xl bg-white/12 p-3">
                <span aria-hidden className="text-3xl">
                  🧘
                </span>
                <div>
                  <dt className="text-sm text-white/80">{t("noSpendDays")}</dt>
                  <dd className="text-xl font-bold">{t("daysCount", { count: r.noSpendDays })}</dd>
                </div>
              </div>
            ) : null}
            {r.biggestDay ? (
              <div className="flex items-center gap-3 rounded-2xl bg-white/12 p-3">
                <span aria-hidden className="text-3xl">
                  🛍️
                </span>
                <div>
                  <dt className="text-sm text-white/80">{t("biggestDay")}</dt>
                  <dd className="text-lg font-bold tabular-nums">
                    {t("biggestDayBody", {
                      date: f.dayName(r.biggestDay.day),
                      amount: f.money(r.biggestDay.expenseMinor),
                    })}
                  </dd>
                </div>
              </div>
            ) : null}
          </dl>
        </>
      ),
    });
  }

  out.push({
    id: "habits",
    tone: "amber",
    content: (
      <>
        <Kicker>{t("habitsKicker")}</Kicker>
        <dl className="grid grid-cols-2 gap-3">
          {[
            { emoji: "🔥", label: t("bestStreakShort"), value: t("daysCount", { count: r.bestStreak }) },
            { emoji: "⚡", label: t("challengesWon"), value: r.challengesWon },
            { emoji: "🎯", label: t("goalsDone"), value: r.goalsDone.length },
            { emoji: "✍️", label: t("entries"), value: r.entries },
          ].map((s) => (
            <div key={s.label} className="flex flex-col gap-0.5 rounded-2xl bg-white/12 p-3">
              <dt className="flex items-center gap-1.5 text-sm leading-tight text-white/80">
                <span aria-hidden>{s.emoji}</span>
                {s.label}
              </dt>
              <dd className="mt-auto text-xl font-bold tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>
        {r.goalsDone.length ? (
          <p className="text-pretty text-white/85">{t("goalsList", { goals: r.goalsDone.slice(0, 3).join(", ") })}</p>
        ) : null}
        <div className="mt-auto flex flex-col gap-2">
          <p className="font-semibold">{t("achievements", { count: unlocked.length, total: r.achievements.length })}</p>
          <ul className="flex flex-wrap gap-1.5">
            {r.achievements.map((a) => (
              <li
                key={a.id}
                className={cn(
                  "flex size-9 items-center justify-center rounded-pill text-lg",
                  a.unlocked ? "bg-white/25" : "bg-black/15 opacity-50 grayscale",
                )}
              >
                <span aria-hidden>{a.emoji}</span>
                <span className="sr-only">
                  {te(`achievements.${a.id}` as "achievements.firstEntry")}:{" "}
                  {a.unlocked ? te("unlocked") : te("locked")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </>
    ),
  });

  const PERSONA_EMOJI = { starter: "🚀", saver: "💎", steady: "⚖️", comeback: "🌱" } as const;
  out.push({
    id: "outro",
    tone: "indigo",
    content: (
      <>
        <Kicker>{t("outroKicker", { year: r.year })}</Kicker>
        <span aria-hidden className="text-7xl">
          {PERSONA_EMOJI[r.persona]}
        </span>
        <div className="flex flex-col gap-2">
          <Big>{t(`persona.${r.persona}Title`)}</Big>
          <p className="text-lg text-pretty text-white/90">{t(`persona.${r.persona}Body`, { next: r.year + 1 })}</p>
        </div>
        {r.expenseChange !== null ? (
          <p className="rounded-2xl bg-white/12 p-3 text-pretty" data-testid="recap-change">
            {r.expenseChange <= 0
              ? t("spentLess", { percent: Math.abs(r.expenseChange), year: r.year - 1 })
              : t("spentMore", { percent: r.expenseChange, year: r.year - 1 })}
          </p>
        ) : null}
        <div className="mt-auto flex flex-wrap gap-2">
          <Button asChild variant="secondary" className="bg-white text-(--recap-indigo-from) hover:bg-white/90">
            <Link href="/insights">{t("seeInsights")}</Link>
          </Button>
          <Button asChild variant="ghost" className="text-white hover:bg-white/15">
            <Link href="/challenges">{t("seeChallenges")}</Link>
          </Button>
        </div>
      </>
    ),
  });

  return out;
}
