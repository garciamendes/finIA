import { z } from "zod";
import { COLOR_KEYS } from "@/db/schema";
import { ISO_DAY } from "@/lib/dates";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

const fields = {
  name: z.string().trim().min(1).max(60),
  icon: z.string().regex(/^[a-z0-9-]{1,40}$/),
  color: z.enum(COLOR_KEYS),
  targetMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
  targetDate: z.string().regex(ISO_DAY).nullable().default(null),
  accountId: z.uuid().nullable().default(null),
};

export const createGoalSchema = z.object({ id: z.uuid(), householdId: z.uuid(), ...fields });
export const updateGoalSchema = z.object({ id: z.uuid(), ...fields });
export const goalFlagSchema = z.object({ id: z.uuid(), value: z.boolean() });

export const contributeSchema = z.object({
  id: z.uuid(),
  householdId: z.uuid(),
  goalId: z.uuid(),
  /** Positive puts money in, negative takes it out. */
  amountMinor: z
    .number()
    .int()
    .refine((v) => v !== 0 && Math.abs(v) <= MAX_AMOUNT_MINOR),
  contributedOn: z.string().regex(ISO_DAY),
  note: z
    .string()
    .trim()
    .max(120)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .default(null),
});
