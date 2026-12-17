import { z } from "zod";
import { locales } from "@/i18n/routing";

export const emailSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email({ message: "validation.emailInvalid" })),
  locale: z.enum(locales),
});

export const otpVerifySchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email({ message: "validation.emailInvalid" })),
  token: z.string().regex(/^\d{6}$/, { message: "validation.codeInvalid" }),
});

/** WebAuthn JSON payloads are validated structurally; the server verifies them cryptographically. */
const base64url = z
  .string()
  .regex(/^[A-Za-z0-9_-]+={0,2}$/)
  .max(16_384);

export const credentialJsonSchema = z
  .object({
    id: base64url,
    rawId: base64url,
    type: z.literal("public-key"),
    response: z.record(z.string(), z.unknown()),
    clientExtensionResults: z.record(z.string(), z.unknown()).optional(),
    authenticatorAttachment: z.string().nullable().optional(),
  })
  .passthrough();

export const passkeyFinishSchema = z.object({
  challengeId: z.string().min(1).max(200),
  credential: credentialJsonSchema,
});

export const passkeyRegisterFinishSchema = passkeyFinishSchema.extend({
  name: z.string().trim().min(1).max(120).optional(),
});

export const passkeyRenameSchema = z.object({
  passkeyId: z.uuid(),
  name: z.string().trim().min(1, { message: "validation.nameRequired" }).max(120),
});

export const passkeyDeleteSchema = z.object({ passkeyId: z.uuid() });

/**
 * Only same-origin relative paths are accepted as post-login destinations
 * (prevents open redirects via `?next=`).
 */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next) return null;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null;
  // Browsers drop tabs and newlines from URLs and read a backslash as "/", so "/\t/evil.com" would become "//evil.com".
  if (next.includes("://") || next.includes("\\") || /[\u0000-\u001f\u007f]/.test(next)) return null;
  return next;
}

export const totpCodeSchema = z.object({
  code: z.string().regex(/^\d{6}$/, { message: "validation.codeInvalid" }),
});

export const totpEnrollConfirmSchema = totpCodeSchema.extend({ factorId: z.uuid() });

export const recoveryCodeSchema = z.object({ code: z.string().trim().min(10).max(40) });
