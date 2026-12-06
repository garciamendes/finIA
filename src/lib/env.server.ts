import "server-only";
import { z } from "zod";

const serverSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SUPABASE_SECRET_KEY: z.string().min(1).optional(),
  /** Signs the app lock cookies (ADR-050). Optional: derived from the secrets above when missing. */
  APP_LOCK_SECRET: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(32).optional()),
  /** Shared secret Vercel Cron sends as `Authorization: Bearer <CRON_SECRET>` (at least 32 characters). */
  CRON_SECRET: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(32).optional()),
  /** Web push (VAPID). Push is off when either is missing. */
  VAPID_PRIVATE_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional()),
  VAPID_SUBJECT: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z
      .string()
      .regex(/^(mailto:|https:\/\/)/)
      .optional(),
  ),
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional()),
  /** AI features are off when the key is missing. */
  ANTHROPIC_API_KEY: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional()),
  /** Only for tests or a gateway; the SDK default (api.anthropic.com) otherwise. */
  ANTHROPIC_BASE_URL: z.preprocess((v) => (v === "" ? undefined : v), z.url().optional()),
  ANTHROPIC_MODEL: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).default("claude-haiku-5-5")),
  /** Model tokens (input + output) each household may use per calendar month. 0 turns AI off. */
  AI_MONTHLY_TOKEN_CAP_PER_HOUSEHOLD: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.coerce.number().int().min(0).default(500_000),
  ),
  /**
   * Bank sync (Open Finance, ADR-051): base64 of 32 random bytes that encrypts
   * members' provider secrets. Bank sync is off when it is missing.
   */
  BANK_SYNC_KEY: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z
      .string()
      .refine((v) => Buffer.from(v, "base64").length === 32, "must be base64 of 32 bytes")
      .optional(),
  ),
  /** Only for tests; https://api.pluggy.ai otherwise. */
  PLUGGY_API_URL: z.preprocess((v) => (v === "" ? undefined : v), z.url().default("https://api.pluggy.ai")),
  RATE_LIMIT_DISABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});

export type ServerEnv = z.infer<typeof serverSchema>;

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  cached ??= serverSchema.parse(process.env);
  return cached;
}
