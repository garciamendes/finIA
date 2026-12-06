"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { subscriptionDismissals } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { asUser } from "@/lib/actions/as-user";
import { subscriptionVisibilitySchema } from "./schemas";

/**
 * "Not a subscription" (hidden: true) or "show again" (hidden: false). Only
 * affects the signed-in user's list and price alerts.
 */
export async function setSubscriptionHidden(input: unknown): Promise<ActionResult> {
  const parsed = subscriptionVisibilitySchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, key, hidden } = parsed.data;
  const result = await asUser("subscriptions", async (tx, user) => {
    if (hidden) {
      await tx.insert(subscriptionDismissals).values({ userId: user.id, householdId, key }).onConflictDoNothing();
    } else {
      await tx
        .delete(subscriptionDismissals)
        .where(
          and(
            eq(subscriptionDismissals.userId, user.id),
            eq(subscriptionDismissals.householdId, householdId),
            eq(subscriptionDismissals.key, key),
          ),
        );
    }
  });
  if (result.ok) revalidatePath("/", "layout");
  return result.ok ? ok() : result;
}
