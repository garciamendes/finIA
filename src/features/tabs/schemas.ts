import { z } from "zod";
import { ISO_DAY } from "@/lib/dates";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

const amount = z.number().int().min(1).max(MAX_AMOUNT_MINOR);
const day = z.string().regex(ISO_DAY);
const note = z
  .string()
  .trim()
  .max(120)
  .nullable()
  .optional()
  .transform((v) => (v ? v : null));

/** One purchase noted on a running tab. */
export const addTabItemSchema = z.object({
  transactionId: z.uuid(),
  amountMinor: amount,
  occurredOn: day,
  note,
});

export const tabItemIdSchema = z.object({ id: z.uuid() });

/** A new running tab: an expense due on `dueOn`, opened with its first purchase. */
export const createTabSchema = z.object({
  /** Client-generated entry id, so a double tap does not open two tabs. */
  id: z.uuid(),
  householdId: z.uuid(),
  name: z.string().trim().min(1).max(120),
  accountId: z.uuid(),
  categoryId: z.uuid().nullable().default(null),
  dueOn: day,
  isPrivate: z.boolean().default(false),
  first: z.object({ amountMinor: amount, occurredOn: day, note }),
});

/** Turns an existing expense into a tab: its current amount becomes the first item. */
export const convertToTabSchema = z.object({ transactionId: z.uuid(), occurredOn: day, note });
