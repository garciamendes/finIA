import { z } from "zod";
import { MAX_IMPORT_ROWS } from "./types";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const importRowSchema = z.object({
  date: day,
  amountMinor: z
    .number()
    .int()
    .refine((n) => n !== 0 && Math.abs(n) < 100_000_000_000_000),
  description: z.string().max(200),
  externalId: z.string().min(1).max(100),
});

export const prepareImportSchema = z.object({
  householdId: z.uuid(),
  accountId: z.uuid(),
  rows: z.array(importRowSchema).min(1).max(MAX_IMPORT_ROWS),
});

export const commitImportSchema = z.object({
  id: z.uuid(),
  householdId: z.uuid(),
  accountId: z.uuid(),
  source: z.enum(["csv", "ofx", "bank"]),
  fileName: z.string().trim().min(1).max(200),
  rows: z
    .array(importRowSchema.extend({ categoryId: z.uuid().nullable() }))
    .min(1)
    .max(MAX_IMPORT_ROWS),
});

export const importBatchIdSchema = z.object({ id: z.uuid() });
