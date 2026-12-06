import { z } from "zod";

const itemId = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);

export const saveBankConnectionSchema = z.object({
  householdId: z.uuid(),
  clientId: z.string().trim().min(1).max(200),
  /** Empty keeps the saved secret. */
  clientSecret: z.string().trim().max(500),
  itemIds: z.array(itemId).min(1).max(10),
  autoImport: z.boolean(),
});

export const householdOnlySchema = z.object({ householdId: z.uuid() });

export const linkBankAccountSchema = z.object({
  householdId: z.uuid(),
  providerAccountId: z.string().min(1).max(100),
  /** Null removes the link. */
  accountId: z.uuid().nullable(),
  label: z.string().trim().min(1).max(120),
});

export const fetchBankRowsSchema = z.object({ householdId: z.uuid(), accountId: z.uuid() });
