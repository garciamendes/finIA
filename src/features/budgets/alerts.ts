import "server-only";
import { sql } from "drizzle-orm";
import type { Tx } from "@/lib/actions/as-user";
import { addMonths, monthStart } from "@/lib/dates";
import { budgetPercent, crossedThreshold, type BudgetThreshold } from "./status";

export type BudgetAlert = { categoryName: string; threshold: BudgetThreshold; percent: number };

/**
 * After an expense of `addedMinor` on `day`, reports whether it pushed its
 * top-level category past 80% or 100% of that month's budget.
 */
export async function budgetAlertFor(
  tx: Tx,
  householdId: string,
  categoryId: string | null,
  day: string,
  addedMinor: number,
): Promise<BudgetAlert | null> {
  if (!categoryId || addedMinor <= 0) return null;
  const from = monthStart(day);
  const to = addMonths(from, 1);
  const [row] = await tx.execute<{ name: string; budget: string | null; spent: string }>(sql`
    with top as (
      select coalesce(p.id, c.id) as id, coalesce(p.name, c.name) as name
      from public.categories c left join public.categories p on p.id = c.parent_id
      where c.id = ${categoryId} and c.kind = 'expense'
    )
    select top.name,
      (select b.amount_minor from public.budgets b
        where b.household_id = ${householdId} and b.category_id = top.id and b.month <= ${from}::date
        order by b.month desc limit 1) as budget,
      coalesce((select sum(ct.total_minor) from public.category_totals(${householdId}, ${from}::date, (${to}::date - 1)) ct
        where ct.type = 'expense'
          and ct.category_id in (select id from public.categories where id = top.id or parent_id = top.id)), 0) as spent
    from top
  `);
  if (!row || row.budget === null) return null;
  const budget = Number(row.budget);
  const spent = Number(row.spent);
  const threshold = crossedThreshold(spent - addedMinor, spent, budget);
  return threshold ? { categoryName: row.name, threshold, percent: budgetPercent(spent, budget) } : null;
}
