"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { budgets } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { asUser } from "@/lib/actions/as-user";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

const setBudgetSchema = z.object({
  householdId: z.uuid(),
  categoryId: z.uuid(),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/),
  /** 0 removes the budget from this month on. */
  amountMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR),
});

/** Sets the budget of a category from `month` on (later months keep it until changed). */
export async function setBudget(input: unknown): Promise<ActionResult> {
  const parsed = setBudgetSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("budgets", async (tx) => {
    await tx
      .insert(budgets)
      .values(parsed.data)
      .onConflictDoUpdate({
        target: [budgets.householdId, budgets.categoryId, budgets.month],
        set: { amountMinor: parsed.data.amountMinor },
      });
  });
  if (result.ok) revalidatePath("/", "layout");
  return result.ok ? ok() : result;
}
