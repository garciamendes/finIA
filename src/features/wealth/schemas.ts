import { z } from "zod";
import { ACCOUNT_OWNERSHIP, COLOR_KEYS, INVESTMENT_KINDS } from "@/db/schema";
import { ISO_DAY } from "@/lib/dates";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

const note = z
  .string()
  .trim()
  .max(120)
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .default(null);

const fields = {
  name: z.string().trim().min(1).max(60),
  kind: z.enum(INVESTMENT_KINDS),
  color: z.enum(COLOR_KEYS),
};

export const createInvestmentSchema = z.object({
  id: z.uuid(),
  householdId: z.uuid(),
  ownership: z.enum(ACCOUNT_OWNERSHIP),
  ...fields,
  /** What it is worth today. */
  valueMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR),
  /** How much money went into it so far (defaults to the value). */
  investedMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR),
  enteredOn: z.string().regex(ISO_DAY),
});

export const updateInvestmentSchema = z.object({ id: z.uuid(), ...fields });

export const investmentFlagSchema = z.object({ id: z.uuid(), value: z.boolean() });

export const recordEntrySchema = z.object({
  id: z.uuid(),
  householdId: z.uuid(),
  investmentId: z.uuid(),
  enteredOn: z.string().regex(ISO_DAY),
  valueMinor: z.number().int().min(0).max(MAX_AMOUNT_MINOR),
  /** Put in (positive) or taken out (negative) since the last update. */
  contributedMinor: z
    .number()
    .int()
    .refine((v) => Math.abs(v) <= MAX_AMOUNT_MINOR),
  note,
});
