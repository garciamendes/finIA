import { z } from "zod";

/** Hide ("not a subscription") or show again a detected subscription, by its key. */
export const subscriptionVisibilitySchema = z.object({
  householdId: z.uuid(),
  key: z.string().trim().min(1).max(120),
  hidden: z.boolean(),
});
