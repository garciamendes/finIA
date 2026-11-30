import { z } from "zod";
import { TRANSACTION_TYPES } from "@/db/schema";
import { ISO_DAY } from "@/lib/dates";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

export const MAX_TAGS = 10;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

export const tagNameSchema = z.string().trim().min(1).max(30);

export const transactionFieldsSchema = z
  .object({
    type: z.enum(TRANSACTION_TYPES),
    amountMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
    accountId: z.uuid(),
    toAccountId: z.uuid().nullable(),
    categoryId: z.uuid().nullable(),
    occurredOn: z.string().regex(ISO_DAY),
    description: optionalText(120),
    notes: optionalText(2000),
    tags: z.array(tagNameSchema).max(MAX_TAGS).default([]),
  })
  .superRefine((v, ctx) => {
    if (v.type === "transfer") {
      if (!v.toAccountId || v.toAccountId === v.accountId)
        ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "validation.transferAccounts" });
      if (v.categoryId) ctx.addIssue({ code: "custom", path: ["categoryId"], message: "validation.transferCategory" });
    } else if (v.toAccountId) {
      ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "invalid" });
    }
  });

export const createTransactionSchema = z.intersection(
  z.object({ id: z.uuid(), householdId: z.uuid() }),
  transactionFieldsSchema,
);

export const updateTransactionSchema = z.intersection(z.object({ id: z.uuid() }), transactionFieldsSchema);

export const transactionIdSchema = z.object({ id: z.uuid() });

const optionalUuid = z.uuid().optional().catch(undefined);
const optionalDay = z.string().regex(ISO_DAY).optional().catch(undefined);
const optionalMinor = z.coerce.number().int().min(0).max(MAX_AMOUNT_MINOR).optional().catch(undefined);

/** List filters, parsed leniently from URL search params (bad values are dropped). */
export const transactionFiltersSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  type: z.enum(TRANSACTION_TYPES).optional().catch(undefined),
  accountId: optionalUuid,
  categoryId: optionalUuid,
  memberId: optionalUuid,
  tagId: optionalUuid,
  from: optionalDay,
  to: optionalDay,
  min: optionalMinor,
  max: optionalMinor,
});

export type TransactionFilters = z.infer<typeof transactionFiltersSchema>;
export type TransactionInput = z.input<typeof createTransactionSchema>;

/** Reads filters from URLSearchParams-like records ("" means unset). */
export function parseFilters(params: Record<string, string | string[] | undefined>): TransactionFilters {
  const flat = Object.fromEntries(
    Object.entries(params)
      .map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])
      .filter(([, v]) => v !== undefined && v !== ""),
  );
  return transactionFiltersSchema.parse(flat);
}

export function activeFilterCount(filters: TransactionFilters): number {
  return Object.entries(filters).filter(([k, v]) => k !== "q" && v !== undefined).length;
}
