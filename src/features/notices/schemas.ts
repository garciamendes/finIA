import { z } from "zod";

export const NOTICE_MAX_LENGTH = 500;

/** A notice to one fellow member or to everyone else in the household (ADR-060). */
export const sendNoticeSchema = z.object({
  /** Client-generated batch id, so a double tap does not send twice. */
  batchId: z.uuid(),
  householdId: z.uuid(),
  /** A member's user id, or "all" for everyone else in the household. */
  to: z.union([z.uuid(), z.literal("all")]),
  body: z.string().trim().min(1).max(NOTICE_MAX_LENGTH),
  /** "Remind if not seen": one more push later to whoever has not opened it. */
  remind: z.boolean().default(false),
  /** When: after a while, tomorrow 8:00, or a local date and time (household time zone). */
  remindIn: z.enum(["30m", "1h", "2h", "4h", "tomorrow", "custom"]).default("4h"),
  remindAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    .optional(),
});

export const REMIND_OPTIONS = ["30m", "1h", "2h", "4h", "tomorrow", "custom"] as const;
export type RemindOption = (typeof REMIND_OPTIONS)[number];
export const DEFAULT_REMIND: RemindOption = "4h";

/** Minutes for the "after a while" options. */
export const REMIND_MINUTES = { "30m": 30, "1h": 60, "2h": 120, "4h": 240 } as const;

/** The reminder sweep runs every 15 minutes, so a reminder is never set sooner (the database enforces it). */
export const MIN_REMIND_MINUTES = 15;
/** Nor later than a week (also enforced by the database). */
export const MAX_REMIND_DAYS = 7;
/** "Tomorrow morning", in the household time zone. */
export const TOMORROW_MORNING = "08:00";

export const noticeIdSchema = z.object({ id: z.uuid() });
export const batchIdSchema = z.object({ batchId: z.uuid() });
export const markReadSchema = z.object({ householdId: z.uuid(), ids: z.array(z.uuid()).max(200).optional() });
