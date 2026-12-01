import "server-only";
import { z } from "zod";

const serverSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SUPABASE_SECRET_KEY: z.string().min(1).optional(),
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
