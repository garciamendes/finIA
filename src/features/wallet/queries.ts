import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import type { Settlement } from "@/features/splits/settle";
import type { HouseholdBill } from "./wallet";

/**
 * Household bills of a period, as the caller may see them under RLS: expenses
 * paid from a shared account or split between members. Private entries are
 * left out on purpose (they are personal and only their author sees them, so
 * counting them would show each member a different picture). Only payments
 * count from settlements: a debt registered directly is a loan, not a bill.
 */
export async function householdBills(
  claims: JwtClaims,
  householdId: string,
  from: string,
  to: string,
): Promise<{ bills: HouseholdBill[]; settlements: Settlement[] }> {
  return withRls(claims, async (tx) => {
    const [billRows, settlementRows] = await Promise.all([
      tx.execute<{
        id: string;
        paid_by: string | null;
        amount_minor: string;
        user_id: string | null;
        share_minor: string | null;
      }>(sql`
        select t.id, t.paid_by, t.amount_minor, s.user_id, s.share_minor
        from public.transactions t
        join public.accounts a on a.id = t.account_id
        left join public.transaction_splits s on s.transaction_id = t.id and t.split_mode is not null
        where t.household_id = ${householdId}
          and t.type = 'expense'
          and t.deleted_at is null
          and not t.is_private
          and t.occurred_on between ${from}::date and ${to}::date
          and (t.split_mode is not null or a.ownership = 'shared')
        order by t.occurred_on, t.created_at, t.id`),
      tx.execute<{ from_user_id: string; to_user_id: string; amount_minor: string }>(sql`
        select from_user_id, to_user_id, amount_minor from public.settlements
        where household_id = ${householdId} and kind = 'payment' and settled_on between ${from}::date and ${to}::date`),
    ]);
    const bills = new Map<string, HouseholdBill>();
    for (const r of billRows) {
      const bill = bills.get(r.id) ?? { paidBy: r.paid_by, amountMinor: Number(r.amount_minor), shares: [] };
      if (r.user_id !== null) bill.shares.push({ userId: r.user_id, shareMinor: Number(r.share_minor) });
      bills.set(r.id, bill);
    }
    return {
      bills: [...bills.values()],
      settlements: settlementRows.map((s) => ({
        fromUserId: s.from_user_id,
        toUserId: s.to_user_id,
        amountMinor: Number(s.amount_minor),
      })),
    };
  });
}
