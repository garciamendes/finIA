import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import type { CATEGORY_KINDS, COLOR_KEYS } from "@/db/schema";

export type CategoryItem = {
  id: string;
  parentId: string | null;
  kind: (typeof CATEGORY_KINDS)[number];
  name: string;
  icon: string;
  color: (typeof COLOR_KEYS)[number];
  archived: boolean;
  /** Transactions in the last 90 days: drives "most used first". */
  recentUses: number;
};

export async function listCategories(claims: JwtClaims, householdId: string): Promise<CategoryItem[]> {
  const rows = await withRls(claims, (tx) =>
    tx.execute<{
      id: string;
      parent_id: string | null;
      kind: CategoryItem["kind"];
      name: string;
      icon: string;
      color: CategoryItem["color"];
      archived_at: string | null;
      recent_uses: string;
    }>(sql`
      select c.id, c.parent_id, c.kind, c.name, c.icon, c.color, c.archived_at,
             (select count(*) from public.transactions t
              where t.category_id = c.id and t.deleted_at is null
                and t.occurred_on >= current_date - 90) as recent_uses
      from public.categories c
      where c.household_id = ${householdId}
      order by c.sort_order, c.name
    `),
  );
  return rows.map((r) => ({
    id: r.id,
    parentId: r.parent_id,
    kind: r.kind,
    name: r.name,
    icon: r.icon,
    color: r.color,
    archived: r.archived_at !== null,
    recentUses: Number(r.recent_uses),
  }));
}
