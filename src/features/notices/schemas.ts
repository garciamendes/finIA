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
  /** "Remind if not seen": one more push four hours later to whoever has not opened it. */
  remind: z.boolean().default(false),
});

/** How long after sending a "remind if not seen" reminder goes out (the database sets it). */
export const NOTICE_REMINDER_HOURS = 4;

export const noticeIdSchema = z.object({ id: z.uuid() });
export const batchIdSchema = z.object({ batchId: z.uuid() });
export const markReadSchema = z.object({ householdId: z.uuid(), ids: z.array(z.uuid()).max(200).optional() });
