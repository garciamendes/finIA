import { z } from "zod";
import { RECURRING_FREQUENCIES, TRANSACTION_TYPES } from "@/db/schema";
import { ISO_DAY } from "@/lib/dates";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

const description = z
  .string()
  .trim()
  .max(120)
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .default(null);

const editable = z.object({
  amountMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
  accountId: z.uuid(),
  toAccountId: z.uuid().nullable().default(null),
  categoryId: z.uuid().nullable().default(null),
  description,
  isPrivate: z.boolean().default(false),
  confirmReceipt: z.boolean().default(true),
  /** Listed on Subscriptions from the first charge (ADR-062). Expenses only. */
  isSubscription: z.boolean().default(false),
  endOn: z.string().regex(ISO_DAY).nullable().default(null),
});

export const createRuleSchema = editable
  .extend({
    id: z.uuid(),
    householdId: z.uuid(),
    type: z.enum(TRANSACTION_TYPES),
    frequency: z.enum(RECURRING_FREQUENCIES),
    intervalCount: z.number().int().min(1).max(12).default(1),
    startOn: z.string().regex(ISO_DAY),
  })
  .superRefine((v, ctx) => {
    if (v.type === "transfer") {
      if (!v.toAccountId || v.toAccountId === v.accountId)
        ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "validation.transferAccounts" });
      if (v.categoryId) ctx.addIssue({ code: "custom", path: ["categoryId"], message: "invalid" });
      if (v.isPrivate) ctx.addIssue({ code: "custom", path: ["isPrivate"], message: "invalid" });
    } else if (v.toAccountId) {
      ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "invalid" });
    }
    if (v.endOn && v.endOn < v.startOn)
      ctx.addIssue({ code: "custom", path: ["endOn"], message: "validation.endBeforeStart" });
  });

export const updateRuleSchema = editable.extend({ id: z.uuid() });

export const ruleIdSchema = z.object({ id: z.uuid() });
export const pauseRuleSchema = z.object({ id: z.uuid(), paused: z.boolean() });
