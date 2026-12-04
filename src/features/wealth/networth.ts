import { addMonths, monthEnd } from "@/lib/dates";

/** Balance of one account at the end of a day (from `account_balances`). */
export type AccountBalanceAt = { day: string; accountId: string; balanceMinor: number };

/** A dated value update of an investment. */
export type InvestmentEntryLite = {
  investmentId: string;
  enteredOn: string;
  /** Tie-break for several updates on the same day (ISO timestamp). */
  createdAt: string;
  valueMinor: number;
  contributedMinor: number;
};

export type NetWorthPoint = {
  day: string;
  /** Accounts with a positive balance. */
  accountsMinor: number;
  investmentsMinor: number;
  /** Accounts below zero (card bills, overdrafts), as a positive number. */
  debtsMinor: number;
  netMinor: number;
};

/**
 * The days a net worth history is sampled on: the last day of each of the
 * `months - 1` previous months, then today.
 */
export function historyDays(today: string, months: number): string[] {
  const days: string[] = [];
  for (let i = months - 1; i >= 1; i--) days.push(monthEnd(addMonths(today, -i)));
  days.push(today);
  return days;
}

function newestFirst(a: InvestmentEntryLite, b: InvestmentEntryLite): number {
  if (a.enteredOn !== b.enteredOn) return a.enteredOn < b.enteredOn ? 1 : -1;
  return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
}

/** Value of one investment on `day`: its latest update on or before that day (0 before the first). */
export function valueOn(entries: InvestmentEntryLite[], day: string): number {
  const latest = entries.filter((e) => e.enteredOn <= day).sort(newestFirst)[0];
  return latest?.valueMinor ?? 0;
}

/**
 * Net worth on each day: accounts above zero plus investments, minus accounts
 * below zero. Days before `since` (when the household started tracking) are
 * dropped, except the last one, so the chart does not show a flat past.
 */
export function netWorthSeries(
  days: string[],
  balances: AccountBalanceAt[],
  entries: InvestmentEntryLite[],
  since: string | null,
): NetWorthPoint[] {
  const byInvestment = new Map<string, InvestmentEntryLite[]>();
  for (const e of entries) byInvestment.set(e.investmentId, [...(byInvestment.get(e.investmentId) ?? []), e]);
  return days
    .filter((day, i) => i === days.length - 1 || since === null || day >= since)
    .map((day) => {
      let accountsMinor = 0;
      let debtsMinor = 0;
      for (const b of balances) {
        if (b.day !== day) continue;
        if (b.balanceMinor >= 0) accountsMinor += b.balanceMinor;
        else debtsMinor -= b.balanceMinor;
      }
      let investmentsMinor = 0;
      for (const list of byInvestment.values()) investmentsMinor += valueOn(list, day);
      return {
        day,
        accountsMinor,
        investmentsMinor,
        debtsMinor,
        netMinor: accountsMinor + investmentsMinor - debtsMinor,
      };
    });
}

export type InvestmentPerformance = {
  valueMinor: number;
  /** Money put in minus money taken out, over all updates. */
  investedMinor: number;
  gainMinor: number;
  /** Gain over what was invested, in percent (one decimal); null when nothing is invested. */
  gainPercent: number | null;
  lastUpdatedOn: string | null;
};

export function investmentPerformance(entries: InvestmentEntryLite[]): InvestmentPerformance {
  const latest = [...entries].sort(newestFirst)[0];
  const valueMinor = latest?.valueMinor ?? 0;
  const investedMinor = entries.reduce((sum, e) => sum + e.contributedMinor, 0);
  const gainMinor = valueMinor - investedMinor;
  return {
    valueMinor,
    investedMinor,
    gainMinor,
    gainPercent: investedMinor > 0 ? Math.round((gainMinor * 1000) / investedMinor) / 10 : null,
    lastUpdatedOn: latest?.enteredOn ?? null,
  };
}

/** "+7,4%" / "−2.5%" in the reader's locale. */
export function signedPercent(percent: number, locale: string): string {
  const text = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Math.abs(percent));
  return `${percent > 0 ? "+" : percent < 0 ? "−" : ""}${text}%`;
}
