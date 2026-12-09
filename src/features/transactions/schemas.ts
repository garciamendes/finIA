import { z } from "zod";
import { RECURRING_FREQUENCIES, SPLIT_MODES, TRANSACTION_TYPES } from "@/db/schema";
import { MAX_INSTALLMENTS } from "@/features/cards/installments";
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

/**
 * How an expense is split between members. `value` is ignored for "equal",
 * is basis points (1% = 100) for "percentage" and minor units for "fixed".
 */
export const splitInputSchema = z.object({
  mode: z.enum(SPLIT_MODES),
  members: z
    .array(z.object({ userId: z.uuid(), value: z.number().int().min(0).max(MAX_AMOUNT_MINOR).default(0) }))
    .min(2)
    .max(20)
    .refine((m) => new Set(m.map((x) => x.userId)).size === m.length, "duplicate"),
});
export type SplitInput = z.infer<typeof splitInputSchema>;

const baseFields = z.object({
  type: z.enum(TRANSACTION_TYPES),
  amountMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
  accountId: z.uuid(),
  toAccountId: z.uuid().nullable(),
  categoryId: z.uuid().nullable(),
  occurredOn: z.string().regex(ISO_DAY),
  description: optionalText(120),
  notes: optionalText(2000),
  tags: z.array(tagNameSchema).max(MAX_TAGS).default([]),
  isPrivate: z.boolean().default(false),
  /** Member who paid; null means the author. */
  paidBy: z.uuid().nullable().default(null),
  split: splitInputSchema.nullable().default(null),
});

type BaseFields = z.infer<typeof baseFields>;

function refineFields(v: BaseFields, ctx: z.RefinementCtx) {
  if (v.isPrivate && v.type === "transfer") ctx.addIssue({ code: "custom", path: ["isPrivate"], message: "invalid" });
  if (v.split) {
    if (v.type !== "expense") ctx.addIssue({ code: "custom", path: ["split"], message: "invalid" });
    if (v.isPrivate) ctx.addIssue({ code: "custom", path: ["split"], message: "validation.privateSplit" });
    if (v.split.mode === "percentage" && v.split.members.reduce((a, m) => a + m.value, 0) !== 10_000)
      ctx.addIssue({ code: "custom", path: ["split"], message: "validation.splitPercent" });
    if (v.split.mode === "fixed" && v.split.members.reduce((a, m) => a + m.value, 0) !== v.amountMinor)
      ctx.addIssue({ code: "custom", path: ["split"], message: "validation.splitTotal" });
  }
  if (v.type === "transfer") {
    if (!v.toAccountId || v.toAccountId === v.accountId)
      ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "validation.transferAccounts" });
    if (v.categoryId) ctx.addIssue({ code: "custom", path: ["categoryId"], message: "validation.transferCategory" });
  } else if (v.toAccountId) {
    ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "invalid" });
  }
}

export const transactionFieldsSchema = baseFields.superRefine(refineFields);

/**
 * Quick entry can also start a repeating rule (the first occurrence is posted
 * right away when due) or split a card purchase into installments.
 */
export const createTransactionSchema = baseFields
  .extend({
    id: z.uuid(),
    householdId: z.uuid(),
    installments: z.number().int().min(1).max(MAX_INSTALLMENTS).default(1),
    repeat: z.enum(RECURRING_FREQUENCIES).nullable().default(null),
    /** A repeating expense the person called a subscription (ADR-062). */
    subscription: z.boolean().default(false),
  })
  .superRefine((v, ctx) => {
    refineFields(v, ctx);
    if (v.installments > 1) {
      if (v.type !== "expense") ctx.addIssue({ code: "custom", path: ["installments"], message: "invalid" });
      if (v.repeat || v.split)
        ctx.addIssue({ code: "custom", path: ["installments"], message: "validation.installmentsAlone" });
      if (v.amountMinor < v.installments) ctx.addIssue({ code: "custom", path: ["installments"], message: "invalid" });
    }
    if (v.repeat && v.split) ctx.addIssue({ code: "custom", path: ["repeat"], message: "validation.repeatSplit" });
    if (v.subscription && (v.type !== "expense" || v.repeat !== "monthly"))
      ctx.addIssue({ code: "custom", path: ["subscription"], message: "invalid" });
  });

export const updateTransactionSchema = baseFields.extend({ id: z.uuid() }).superRefine(refineFields);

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
