import { merchantKey } from "@/features/import/merchant";
import { addMonths, daysBetween } from "@/lib/dates";

/** One expense entry, as the detector sees it. */
export type Charge<C = unknown> = {
  occurredOn: string;
  amountMinor: number;
  description: string | null;
  /** Recurring rule that posted the entry, if any. */
  ruleId: string | null;
  /** The rule repeats every month (so two entries are enough to call it a subscription). */
  monthlyRule: boolean;
  /** Posted by a monthly rule the person marked as a subscription: one charge is enough (ADR-062). */
  subscriptionRule?: boolean;
  /** Category, account and the like: carried through from the latest charge. */
  meta: C;
};

export type PriceIncrease = { fromMinor: number; toMinor: number; on: string; percent: number };

export type Subscription<C = unknown> = {
  /** Stable id: the merchant key of the description, or `rule:<id>` for rule entries without one. */
  key: string;
  name: string;
  meta: C;
  /** Latest price. */
  amountMinor: number;
  firstChargedOn: string;
  lastChargedOn: string;
  /** About a month after the last charge. */
  nextChargeOn: string;
  chargeCount: number;
  /** Charged in the last ACTIVE_DAYS days; otherwise it was probably cancelled. */
  active: boolean;
  /** The latest time the price went up by more than PRICE_TOLERANCE. */
  increase: PriceIncrease | null;
  /** Newest first. */
  history: Array<{ on: string; amountMinor: number }>;
};

/** Days between two monthly charges: a month, give or take, or two when one month was not logged. */
export const MONTHLY_GAP = { min: 20, max: 70 } as const;
/** Charges needed before a repeating expense counts (two when a monthly recurring rule posts it). */
export const MIN_CHARGES = 3;
/** Without a charge for this long, a subscription is listed as stopped. */
export const ACTIVE_DAYS = 45;
/** Stopped subscriptions older than this are dropped. */
export const FORGET_DAYS = 180;
/** Prices within 5% count as the same (card charges in foreign currency move a little every month). */
export const PRICE_TOLERANCE = 0.05;

/** The key that groups entries of one subscription, or null when the entry cannot be grouped. */
export function chargeKey(charge: Pick<Charge, "description" | "ruleId">): string | null {
  const fromText = charge.description ? merchantKey(charge.description) : "";
  if (fromText) return fromText;
  return charge.ruleId ? `rule:${charge.ruleId}` : null;
}

function samePrice(a: number, b: number): boolean {
  return Math.abs(b - a) <= Math.max(a, b) * PRICE_TOLERANCE;
}

/** Whole percent from `from` to `to`. */
export function percentRise(from: number, to: number): number {
  return from > 0 ? Math.round(((to - from) / from) * 100) : 0;
}

/**
 * Finds expenses that repeat every month (streaming, apps, gym...) in a list of
 * entries. Entries are grouped by merchant (see `chargeKey`); a group is a
 * subscription when its latest charges came about a month apart, at least
 * MIN_CHARGES times, at a mostly steady price. A price that moved by more than
 * PRICE_TOLERANCE in at most half of the steps is still steady, so a price rise
 * does not hide a subscription, while a supermarket visited monthly does not
 * show up as one. Sorted: active first, most expensive first.
 */
export function detectSubscriptions<C>(charges: Charge<C>[], today: string): Subscription<C>[] {
  const groups = new Map<string, Charge<C>[]>();
  for (const charge of charges) {
    if (charge.amountMinor <= 0) continue;
    const key = chargeKey(charge);
    if (!key) continue;
    const list = groups.get(key);
    if (list) list.push(charge);
    else groups.set(key, [charge]);
  }

  const found: Subscription<C>[] = [];
  for (const [key, list] of groups) {
    const sorted = list
      .filter((c) => c.occurredOn <= today)
      .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.amountMinor - b.amountMinor);
    if (sorted.length === 0) continue;

    // The latest run of charges spaced about a month apart.
    const run = [sorted[sorted.length - 1]!];
    for (let i = sorted.length - 2; i >= 0; i--) {
      const gap = daysBetween(sorted[i]!.occurredOn, run[0]!.occurredOn);
      if (gap < MONTHLY_GAP.min || gap > MONTHLY_GAP.max) break;
      run.unshift(sorted[i]!);
    }

    const fromRule = run.every((c) => c.monthlyRule);
    const marked = run.every((c) => c.subscriptionRule);
    if (run.length < (marked ? 1 : fromRule ? 2 : MIN_CHARGES)) continue;

    let steady = 0;
    let increase: PriceIncrease | null = null;
    for (let i = 1; i < run.length; i++) {
      const before = run[i - 1]!.amountMinor;
      const after = run[i]!.amountMinor;
      if (samePrice(before, after)) steady++;
      else if (after > before)
        increase = { fromMinor: before, toMinor: after, on: run[i]!.occurredOn, percent: percentRise(before, after) };
    }
    if (!fromRule && steady * 2 < run.length - 1) continue;

    const last = run[run.length - 1]!;
    const sinceLast = daysBetween(last.occurredOn, today);
    if (sinceLast > FORGET_DAYS) continue;

    found.push({
      key,
      name: last.description?.trim() || "",
      meta: last.meta,
      amountMinor: last.amountMinor,
      firstChargedOn: run[0]!.occurredOn,
      lastChargedOn: last.occurredOn,
      nextChargeOn: addMonths(last.occurredOn, 1),
      chargeCount: run.length,
      active: sinceLast <= ACTIVE_DAYS,
      increase,
      history: run
        .slice(-12)
        .reverse()
        .map((c) => ({ on: c.occurredOn, amountMinor: c.amountMinor })),
    });
  }

  return found.sort(
    (a, b) => Number(b.active) - Number(a.active) || b.amountMinor - a.amountMinor || a.key.localeCompare(b.key),
  );
}

/** What the active subscriptions cost per month and per year. */
export function subscriptionTotals(subscriptions: Pick<Subscription, "active" | "amountMinor">[]) {
  const monthlyMinor = subscriptions.filter((s) => s.active).reduce((sum, s) => sum + s.amountMinor, 0);
  return { monthlyMinor, yearlyMinor: monthlyMinor * 12 };
}

/** The price went up recently (within `days` before `today`): shown as a badge and pushed once. */
export function recentIncrease(subscription: Pick<Subscription, "active" | "increase">, today: string, days: number) {
  const inc = subscription.increase;
  if (!subscription.active || !inc) return null;
  const age = daysBetween(inc.on, today);
  return age >= 0 && age <= days ? inc : null;
}
