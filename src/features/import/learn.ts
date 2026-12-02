import { sql } from "drizzle-orm";
import { merchantCategoryMap } from "@/db/schema";
import type { Tx } from "@/lib/actions/as-user";
import { merchantKey } from "./merchant";

/**
 * Remembers "this merchant goes in this category" for the household, so the
 * next import, natural-language entry or receipt picks it without AI. Called
 * when a user picks or corrects a category. Private entries are skipped: the
 * map is shared with every member.
 */
export async function learnCategory(
  tx: Tx,
  entry: {
    householdId: string;
    description: string | null;
    type: string;
    categoryId: string | null;
    isPrivate: boolean;
  },
) {
  const { categoryId } = entry;
  if (entry.isPrivate || !entry.description || !categoryId) return;
  const kind = entry.type;
  if (kind !== "expense" && kind !== "income") return;
  const merchant = merchantKey(entry.description);
  if (!merchant) return;
  // Savepoint: learning is best-effort and must never fail the entry itself.
  await tx
    .transaction((sp) =>
      sp
        .insert(merchantCategoryMap)
        .values({ householdId: entry.householdId, merchant, kind, categoryId })
        .onConflictDoUpdate({
          target: [merchantCategoryMap.householdId, merchantCategoryMap.merchant, merchantCategoryMap.kind],
          set: {
            categoryId: sql`excluded.category_id`,
            hits: sql`case when ${merchantCategoryMap.categoryId} = excluded.category_id then ${merchantCategoryMap.hits} + 1 else 1 end`,
          },
        }),
    )
    .catch((error: unknown) => console.warn("[learn] skipped", error));
}
