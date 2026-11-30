import { z } from "zod";
import { ACCOUNT_OWNERSHIP, ACCOUNT_TYPES, COLOR_KEYS } from "@/db/schema";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

const minor = z.number().int().min(-MAX_AMOUNT_MINOR).max(MAX_AMOUNT_MINOR);
const day = z.number().int().min(1).max(31);

export const accountFieldsSchema = z.object({
  name: z.string().trim().min(1, { message: "validation.nameRequired" }).max(60, { message: "validation.nameTooLong" }),
  initialBalanceMinor: minor,
  color: z.enum(COLOR_KEYS),
  creditCard: z
    .object({ closingDay: day, dueDay: day, limitMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR).nullable() })
    .nullable(),
});

export const createAccountSchema = accountFieldsSchema.extend({
  householdId: z.uuid(),
  type: z.enum(ACCOUNT_TYPES),
  ownership: z.enum(ACCOUNT_OWNERSHIP),
});

export const updateAccountSchema = accountFieldsSchema.extend({ accountId: z.uuid() });

export const archiveAccountSchema = z.object({ accountId: z.uuid(), archived: z.boolean() });

export type CreateAccountInput = z.input<typeof createAccountSchema>;
export type UpdateAccountInput = z.input<typeof updateAccountSchema>;
