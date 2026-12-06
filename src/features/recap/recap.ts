import { addDays, clampedDay, daysBetween } from "@/lib/dates";
import { streakFrom } from "@/features/engagement/streak";

/** Income and spending of one day (transfers left out). */
export type DayTotals = { day: string; incomeMinor: number; expenseMinor: number };

export type RecapCategory = {
  /** Null for spending without a category. */
  id: string | null;
  name: string | null;
  icon: string;
  color: string;
  spentMinor: number;
};

export type RecapInput = {
  year: number;
  /** Household's local today; the year is cut there when it is still running. */
  today: string;
  /** Daily totals inside the year (any order, days without entries may be missing). */
  days: DayTotals[];
  /** Spending of the year per top-level category (subcategories rolled up). */
  categories: RecapCategory[];
  /** Spending from Jan 1 to the same day of the year before; null when there was nothing then. */
  previousExpenseMinor: number | null;
  biggestExpense: { description: string | null; category: string | null; amountMinor: number; day: string } | null;
  /** Entries dated inside the year that the viewer can see. */
  entries: number;
  /** Local days on which the viewer logged something by hand during the year. */
  loggedDays: string[];
  challengesWon: number;
  goalsDone: string[];
  achievements: Array<{ id: string; emoji: string; unlocked: boolean }>;
};

/** One-line verdict on the year, shown on the last card. */
export type RecapPersona = "starter" | "saver" | "steady" | "comeback";

export type Recap = {
  year: number;
  from: string;
  /** Last day covered: Dec 31, or today while the year is still running. */
  to: string;
  running: boolean;
  hasData: boolean;
  incomeMinor: number;
  expenseMinor: number;
  /** Income minus spending (negative when more went out than came in). */
  savedMinor: number;
  /** Saved as a whole percent of income; null without income. */
  savingsRate: number | null;
  months: Array<{ month: string; incomeMinor: number; expenseMinor: number }>;
  /** Finished month with the most left over (only when something was left). */
  bestMonth: { month: string; netMinor: number } | null;
  priciestMonth: { month: string; expenseMinor: number } | null;
  /** Up to five categories with their share of the year's spending (whole percent). */
  topCategories: Array<RecapCategory & { share: number }>;
  biggestDay: { day: string; expenseMinor: number } | null;
  biggestExpense: RecapInput["biggestExpense"];
  /** Days without any spending, from the first entry of the year on. */
  noSpendDays: number;
  trackedDays: number;
  /** Spending against the same period a year before, in whole percent (negative = spent less). */
  expenseChange: number | null;
  entries: number;
  bestStreak: number;
  challengesWon: number;
  goalsDone: string[];
  achievements: RecapInput["achievements"];
  persona: RecapPersona;
};

const TOP_CATEGORIES = 5;
/** Less history than this reads as a first year, whatever the numbers say. */
const STARTER_DAYS = 60;
const SAVER_RATE = 20;

/**
 * Which recap to offer by default: the running year from December on, the
 * year that just ended during January, otherwise the running year.
 */
export function defaultRecapYear(today: string): number {
  const year = Number(today.slice(0, 4));
  return today.slice(5, 7) === "01" ? year - 1 : year;
}

/** Year whose recap the home page invites to (December and January only), else null. */
export function recapBannerYear(today: string): number | null {
  const month = today.slice(5, 7);
  if (month === "12") return Number(today.slice(0, 4));
  if (month === "01") return Number(today.slice(0, 4)) - 1;
  return null;
}

/** First and last day a recap of `year` covers, given the household's today. */
export function recapRange(year: number, today: string): { from: string; to: string; running: boolean } {
  const from = clampedDay(year, 1, 1);
  const end = clampedDay(year, 12, 31);
  const running = today < end;
  return { from, to: running ? today : end, running };
}

/** Same calendar day one year earlier (Feb 29 becomes Feb 28). */
export function yearBefore(day: string): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return clampedDay(y - 1, m, d);
}

function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

export function persona(r: Pick<Recap, "trackedDays" | "savingsRate" | "savedMinor">): RecapPersona {
  if (r.trackedDays < STARTER_DAYS) return "starter";
  if (r.savingsRate !== null && r.savingsRate >= SAVER_RATE) return "saver";
  return r.savedMinor >= 0 ? "steady" : "comeback";
}

/** Turns a year of household data into the numbers the recap cards show. */
export function buildRecap(input: RecapInput): Recap {
  const { from, to, running } = recapRange(input.year, input.today);
  const days = input.days.filter((d) => d.day >= from && d.day <= to);

  const incomeMinor = days.reduce((s, d) => s + d.incomeMinor, 0);
  const expenseMinor = days.reduce((s, d) => s + d.expenseMinor, 0);
  const savedMinor = incomeMinor - expenseMinor;

  const lastMonth = Number(to.slice(5, 7));
  const months = Array.from({ length: lastMonth }, (_, i) => {
    const month = clampedDay(input.year, i + 1, 1);
    const prefix = month.slice(0, 7);
    const inMonth = days.filter((d) => d.day.startsWith(prefix));
    return {
      month,
      incomeMinor: inMonth.reduce((s, d) => s + d.incomeMinor, 0),
      expenseMinor: inMonth.reduce((s, d) => s + d.expenseMinor, 0),
    };
  });

  let bestMonth: Recap["bestMonth"] = null;
  let priciestMonth: Recap["priciestMonth"] = null;
  for (const m of months) {
    const net = m.incomeMinor - m.expenseMinor;
    // A month still running (salary in, bills to come) is not judged yet.
    const open = running && m.month === clampedDay(input.year, lastMonth, 1);
    if (!open && net > 0 && (!bestMonth || net > bestMonth.netMinor)) bestMonth = { month: m.month, netMinor: net };
    if (m.expenseMinor > 0 && (!priciestMonth || m.expenseMinor > priciestMonth.expenseMinor))
      priciestMonth = { month: m.month, expenseMinor: m.expenseMinor };
  }

  let biggestDay: Recap["biggestDay"] = null;
  for (const d of days)
    if (d.expenseMinor > 0 && (!biggestDay || d.expenseMinor > biggestDay.expenseMinor))
      biggestDay = { day: d.day, expenseMinor: d.expenseMinor };

  const active = days.filter((d) => d.incomeMinor > 0 || d.expenseMinor > 0).map((d) => d.day);
  const firstDay = active.length ? active.reduce((a, b) => (a < b ? a : b)) : null;
  const trackedDays = firstDay ? daysBetween(firstDay, to) + 1 : 0;
  const spendDays = new Set(days.filter((d) => d.expenseMinor > 0).map((d) => d.day)).size;

  const spent = input.categories.filter((c) => c.spentMinor > 0).sort((a, b) => b.spentMinor - a.spentMinor);
  const categoryTotal = spent.reduce((s, c) => s + c.spentMinor, 0);

  const logged = input.loggedDays.filter((d) => d >= from && d <= to);
  const savingsRate = incomeMinor > 0 ? Math.round((savedMinor / incomeMinor) * 100) : null;
  const expenseChange =
    input.previousExpenseMinor && input.previousExpenseMinor > 0 && expenseMinor > 0
      ? Math.round(((expenseMinor - input.previousExpenseMinor) / input.previousExpenseMinor) * 100)
      : null;

  return {
    year: input.year,
    from,
    to,
    running,
    hasData: active.length > 0,
    incomeMinor,
    expenseMinor,
    savedMinor,
    savingsRate,
    months,
    bestMonth,
    priciestMonth,
    topCategories: spent.slice(0, TOP_CATEGORIES).map((c) => ({ ...c, share: percent(c.spentMinor, categoryTotal) })),
    biggestDay,
    biggestExpense: input.biggestExpense,
    noSpendDays: Math.max(0, trackedDays - spendDays),
    trackedDays,
    expenseChange,
    entries: input.entries,
    // Streaks reaching past the year's end do not count beyond it.
    bestStreak: logged.length ? streakFrom(logged, addDays(to, 1)).best : 0,
    challengesWon: input.challengesWon,
    goalsDone: input.goalsDone,
    achievements: input.achievements,
    persona: persona({ trackedDays, savingsRate, savedMinor }),
  };
}
