import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import type { COLOR_KEYS } from "@/db/schema";
import { addMonths } from "@/lib/dates";
import { budgetLevel, budgetPercent, type BudgetLevel } from "./status";

export type BudgetLine = {
  categoryId: string;
  name: string;
  icon: string;
  color: (typeof COLOR_KEYS)[number];
  /** Effective budget for the month (carried forward from the latest earlier month), or null. */
  budgetMinor: number | null;
  /** Spent in the month, subcategories included (other members' private entries count too). */
  spentMinor: number;
  percent: number;
  level: BudgetLevel;
};

/** Every top-level expense category with its budget and spending for `month` (YYYY-MM-01). */
export async function monthBudgets(claims: JwtClaims, householdId: string, month: string): Promise<BudgetLine[]> {
  const end = addMonths(month, 1);
  const rows = await withRls(claims, (tx) =>
    tx.execute<{
      id: string;
      name: string;
      icon: string;
      color: BudgetLine["color"];
      budget: string | null;
      spent: string;
    }>(sql`
      with totals as (
        select category_id, total_minor from public.category_totals(${householdId}, ${month}::date, (${end}::date - 1))
        where type = 'expense'
      )
      select c.id, c.name, c.icon, c.color,
        (select b.amount_minor from public.budgets b
          where b.household_id = c.household_id and b.category_id = c.id and b.month <= ${month}::date
          order by b.month desc limit 1) as budget,
        coalesce((select sum(t.total_minor) from totals t
          where t.category_id = c.id or t.category_id in (select s.id from public.categories s where s.parent_id = c.id)), 0) as spent
      from public.categories c
      where c.household_id = ${householdId} and c.kind = 'expense' and c.parent_id is null and c.archived_at is null
      order by c.sort_order, c.name
    `),
  );
  return rows.map((r) => {
    const budget = r.budget === null || Number(r.budget) === 0 ? null : Number(r.budget);
    const spent = Number(r.spent);
    return {
      categoryId: r.id,
      name: r.name,
      icon: r.icon,
      color: r.color,
      budgetMinor: budget,
      spentMinor: spent,
      percent: budget === null ? 0 : budgetPercent(spent, budget),
      level: budget === null ? "ok" : budgetLevel(spent, budget),
    };
  });
}
