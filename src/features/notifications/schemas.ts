import { z } from "zod";

export const pushSubscriptionSchema = z.object({
  endpoint: z.url().startsWith("https://").max(1000),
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
