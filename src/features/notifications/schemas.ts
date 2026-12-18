import { z } from "zod";

/**
 * The browsers' push services. The server POSTs to the saved endpoint, so any
 * other host would let a user aim the server at arbitrary URLs (SSRF). Mirrors
 * `private.is_push_endpoint` in the database.
 */
export const PUSH_ENDPOINT =
  /^https:\/\/(fcm\.googleapis\.com|web\.push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\//;

export const pushSubscriptionSchema = z.object({
  endpoint: z.url().max(1000).regex(PUSH_ENDPOINT),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

export const preferencesSchema = z.object({
  bills: z.boolean(),
  budgets: z.boolean(),
  invites: z.boolean(),
  goals: z.boolean(),
  weekly: z.boolean(),
  subscriptions: z.boolean(),
  incomes: z.boolean().default(true),
  notices: z.boolean().default(true),
  payments: z.boolean().default(true),
});
