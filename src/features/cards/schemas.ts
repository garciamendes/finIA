import { z } from "zod";
import { ISO_DAY } from "@/lib/dates";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

export const payInvoiceSchema = z.object({
  id: z.uuid(),
  householdId: z.uuid(),
  cardAccountId: z.uuid(),
  fromAccountId: z.uuid(),
  /** Invoice being paid (YYYY-MM-01). */
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/),
  amountMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
  paidOn: z.string().regex(ISO_DAY),
});
