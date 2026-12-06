import { addDays, monthEnd } from "@/lib/dates";

/** One thing still to pay or receive (a rule occurrence, a card bill or a scheduled entry). */
export type DueItem = { dueOn: string; amountMinor: number; direction: "out" | "in" | "none" };

export type MonthSummary = {
  /** Expenses already posted this month, up to today. */
  spentMinor: number;
  /** Bills, rule occurrences and scheduled expenses due from today to the month's last day (overdue ones too). */
  toPayMinor: number;
  /** Income still expected this month (recurring salary, scheduled income). */
  toReceiveMinor: number;
  /** Cash in non-card accounts after paying `toPayMinor` and receiving `toReceiveMinor`. */
  leftMinor: number;
};

/**
 * The month at a glance on the home page. "Left" starts from cash (accounts
 * that are not credit cards), so card purchases count once: through the card
 * bill in "to pay", never again through the card's negative balance.
 */
export function monthSummary(input: {
  today: string;
  liquidMinor: number;
  spentMinor: number;
  upcoming: DueItem[];
}): MonthSummary {
  const last = monthEnd(input.today);
  let toPayMinor = 0;
  let toReceiveMinor = 0;
  for (const item of input.upcoming) {
    if (item.dueOn > last) continue;
    if (item.direction === "out") toPayMinor += item.amountMinor;
    else if (item.direction === "in") toReceiveMinor += item.amountMinor;
  }
  return {
    spentMinor: input.spentMinor,
    toPayMinor,
    toReceiveMinor,
    leftMinor: input.liquidMinor - toPayMinor + toReceiveMinor,
  };
}

/** Widths (percent, summing to 100) of the spent / to pay / left segments. */
export function summaryBar(s: MonthSummary): { spent: number; toPay: number; left: number } {
  const left = Math.max(0, s.leftMinor);
  const total = s.spentMinor + s.toPayMinor + left;
  if (total <= 0) return { spent: 0, toPay: 0, left: 0 };
  const spent = Math.round((s.spentMinor / total) * 1000) / 10;
  const toPay = Math.round((s.toPayMinor / total) * 1000) / 10;
  return { spent, toPay, left: Math.max(0, Math.round((100 - spent - toPay) * 10) / 10) };
}

export type CashRunway = {
  /** Last day looked at: the day before the next income, or the month's last day when none is expected. */
  untilOn: string;
  /** Date of the next expected income inside the window, if any. */
  incomeOn: string | null;
  /** Lowest cash balance reached up to `untilOn`, and the first day it is reached. */
  lowMinor: number;
  lowOn: string;
};

/**
 * Lowest point of cash before the next income arrives (ADR-045): starting
 * from cash today, takes out each bill on its due date (overdue ones today)
 * and the average everyday spending on each day after today (ADR-051),
 * until the day before the next expected income, or the month's end when no
 * income is coming. Null when no bill falls in that window, since there is
 * nothing to warn about.
 */
export function cashRunway(input: {
  today: string;
  liquidMinor: number;
  upcoming: DueItem[];
  dailySpendMinor?: number;
}): CashRunway | null {
  const due = (item: DueItem) => (item.dueOn < input.today ? input.today : item.dueOn);
  const moving = input.upcoming.filter((i) => i.direction !== "none");
  const incomeOn =
    moving
      .filter((i) => i.direction === "in" && due(i) > input.today)
      .map(due)
      .sort()[0] ?? null;
  const untilOn = incomeOn ? addDays(incomeOn, -1) : monthEnd(input.today);
  if (!moving.some((i) => i.direction === "out" && due(i) <= untilOn)) return null;
  const daily = Math.max(0, input.dailySpendMinor ?? 0);
  let known = input.liquidMinor;
  let lowMinor = Number.POSITIVE_INFINITY;
  let lowOn = input.today;
  for (let i = 0, day = input.today; day <= untilOn; i++, day = addDays(input.today, i)) {
    for (const item of moving) {
      if (due(item) === day) known += item.direction === "out" ? -item.amountMinor : item.amountMinor;
    }
    const balance = known - Math.round(daily * i);
    if (balance < lowMinor) {
      lowMinor = balance;
      lowOn = day;
    }
  }
  return { untilOn, incomeOn, lowMinor, lowOn };
}
