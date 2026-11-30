import { z } from "zod";
import { INVITABLE_ROLES, ROLES } from "@/lib/permissions/capabilities";
import { INVITE_TOKEN_PATTERN, INVITE_TTL_DAYS } from "./invite-token";

/** Currencies offered in the picker (any ISO 4217 code is accepted by the DB). */
export const CURRENCIES = ["BRL", "USD", "EUR", "GBP", "ARS", "CAD", "CHF", "JPY", "MXN", "PYG", "UYU"] as const;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const name = z
  .string()
  .trim()
  .min(1, { message: "validation.nameRequired" })
  .max(60, { message: "validation.householdNameTooLong" });

export const householdFieldsSchema = z.object({
  name,
  currency: z.string().regex(/^[A-Z]{3}$/),
  timezone: z.string().refine(isValidTimeZone, { message: "validation.timezoneInvalid" }),
});

export const updateHouseholdSchema = householdFieldsSchema.extend({ householdId: z.uuid() });

export const householdIdSchema = z.object({ householdId: z.uuid() });

export const createInviteSchema = z.object({
  householdId: z.uuid(),
  role: z.enum(INVITABLE_ROLES),
  label: z
    .string()
    .trim()
    .max(60)
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
  ttlDays: z.coerce
    .number()
    .int()
    .refine((d) => (INVITE_TTL_DAYS as readonly number[]).includes(d)),
});

export const inviteIdSchema = z.object({ inviteId: z.uuid() });

export const inviteTokenSchema = z.object({ token: z.string().regex(INVITE_TOKEN_PATTERN) });

export const memberRoleSchema = z.object({ householdId: z.uuid(), userId: z.uuid(), role: z.enum(ROLES) });

export const memberSchema = z.object({ householdId: z.uuid(), userId: z.uuid() });

export const deleteHouseholdSchema = z.object({ householdId: z.uuid(), confirmName: z.string() });
