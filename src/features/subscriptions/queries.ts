import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import type { COLOR_KEYS } from "@/db/schema";
import { addMonths } from "@/lib/dates";
import { detectSubscriptions, type Charge, type Subscription } from "./detect";

export type SubscriptionMeta = {
  category: { id: string; name: string; icon: string; color: (typeof COLOR_KEYS)[number] } | null;
  accountName: string;
};

export type DetectedSubscription = Subscription<SubscriptionMeta> & { hidden: boolean };

type Row = {
  occurred_on: string;
  amount_minor: string;
  description: string | null;
  recurring_rule_id: string | null;
  monthly_rule: boolean;
  subscription_rule: boolean;
  account_name: string;
  category_id: string | null;
  category_name: string | null;
  category_icon: string | null;
  category_color: (typeof COLOR_KEYS)[number] | null;
};

/** How far back entries are read: enough for a year of price history. */
const LOOKBACK_MONTHS = 13;

/**
 * Subscriptions found in the household's expenses of the last year, read as
 * the viewer (RLS), so entries other members keep private never show up.
 * Installment purchases are left out (they end by themselves). `hidden` marks
 * the ones this user said are not subscriptions.
 */
export async function listSubscriptions(
  claims: JwtClaims,
  householdId: string,
  today: string,
): Promise<DetectedSubscription[]> {
  const since = addMonths(today, -LOOKBACK_MONTHS);
  const [rows, dismissed] = await withRls(claims, (tx) =>
    Promise.all([
      tx.execute<Row>(sql`
        select t.occurred_on::text as occurred_on, t.amount_minor, t.description, t.recurring_rule_id,
               coalesce(r.frequency = 'monthly' and r.interval_count = 1, false) as monthly_rule,
               coalesce(r.is_subscription and r.frequency = 'monthly' and r.interval_count = 1, false) as subscription_rule,
               a.name as account_name,
               c.id as category_id, c.name as category_name, c.icon as category_icon, c.color as category_color
        from public.transactions t
        join public.accounts a on a.id = t.account_id
        left join public.categories c on c.id = t.category_id
        left join public.recurring_rules r on r.id = t.recurring_rule_id
        where t.household_id = ${householdId}
          and t.deleted_at is null
          and t.type = 'expense'
          and t.installment_plan_id is null
          and t.occurred_on between ${since}::date and ${today}::date
      `),
      tx.execute<{ key: string }>(sql`
        select key from public.subscription_dismissals
        where household_id = ${householdId} and user_id = ${claims.sub}
      `),
    ]),
  );
  const charges: Charge<SubscriptionMeta>[] = rows.map((r) => ({
    occurredOn: r.occurred_on,
    amountMinor: Number(r.amount_minor),
    description: r.description,
    ruleId: r.recurring_rule_id,
    monthlyRule: r.monthly_rule,
    subscriptionRule: r.subscription_rule,
    meta: {
      accountName: r.account_name,
      category: r.category_id
        ? { id: r.category_id, name: r.category_name ?? "", icon: r.category_icon ?? "tag", color: r.category_color! }
        : null,
    },
  }));
  const hidden = new Set(dismissed.map((d) => d.key));
  return detectSubscriptions(charges, today).map((s) => ({
    ...s,
    name: s.name || s.meta.category?.name || s.meta.accountName,
    hidden: hidden.has(s.key),
  }));
}
