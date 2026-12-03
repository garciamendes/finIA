import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import { memberBalances, simplifyDebts, type Debt, type SplitExpense } from "./settle";

export type SettlementItem = {
  id: string;
  kind: "payment" | "debt";
  fromUserId: string;
  toUserId: string;
  amountMinor: number;
  settledOn: string;
  note: string | null;
  createdBy: string | null;
};

export type SplitOverview = {
  /** Net per member: positive = is owed, negative = owes. */
  balances: Array<{ userId: string; netMinor: number }>;
  /** Simplest set of payments that settles everyone. */
  debts: Debt[];
  settlements: SettlementItem[];
};

/** Who owes whom, from split expenses (not deleted), registered debts and payments. */
export async function splitOverview(claims: JwtClaims, householdId: string): Promise<SplitOverview> {
  return withRls(claims, async (tx) => {
    const [expenseRows, settlementRows] = await Promise.all([
      tx.execute<{
        id: string;
        paid_by: string | null;
        amount_minor: string;
        user_id: string;
        share_minor: string;
      }>(sql`
        select t.id, t.paid_by, t.amount_minor, s.user_id, s.share_minor
        from public.transactions t join public.transaction_splits s on s.transaction_id = t.id
        where t.household_id = ${householdId} and t.deleted_at is null and t.split_mode is not null`),
      tx.execute<{
        id: string;
        kind: "payment" | "debt";
        from_user_id: string;
        to_user_id: string;
        amount_minor: string;
        settled_on: string;
        note: string | null;
        created_by: string | null;
      }>(sql`
        select id, kind, from_user_id, to_user_id, amount_minor, settled_on::text as settled_on, note, created_by
        from public.settlements where household_id = ${householdId}
        order by settled_on desc, created_at desc limit 50`),
    ]);
    const expenses = new Map<string, SplitExpense>();
    for (const r of expenseRows) {
      if (!r.paid_by) continue;
      const e = expenses.get(r.id) ?? { paidBy: r.paid_by, amountMinor: Number(r.amount_minor), shares: [] };
      e.shares.push({ userId: r.user_id, shareMinor: Number(r.share_minor) });
      expenses.set(r.id, e);
    }
    const settlements = settlementRows.map((r) => ({
      id: r.id,
      kind: r.kind,
      fromUserId: r.from_user_id,
      toUserId: r.to_user_id,
      amountMinor: Number(r.amount_minor),
      settledOn: r.settled_on,
      note: r.note,
      createdBy: r.created_by,
    }));
    // Balances use every settlement, not just the 50 listed.
    const [allSettlements] = await Promise.all([
      tx.execute<{ kind: "payment" | "debt"; from_user_id: string; to_user_id: string; amount_minor: string }>(sql`
        select kind, from_user_id, to_user_id, amount_minor from public.settlements where household_id = ${householdId}`),
    ]);
    const balances = memberBalances(
      [...expenses.values()],
      allSettlements.map((s) => ({
        kind: s.kind,
        fromUserId: s.from_user_id,
        toUserId: s.to_user_id,
        amountMinor: Number(s.amount_minor),
      })),
    );
    return {
      balances: [...balances].map(([userId, netMinor]) => ({ userId, netMinor })).filter((b) => b.netMinor !== 0),
      debts: simplifyDebts(balances),
      settlements,
    };
  });
}
