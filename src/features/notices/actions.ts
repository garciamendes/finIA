"use server";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { householdMembers, householdNotices, households } from "@/db/schema";
import { notifyNotice } from "@/features/notifications/events";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser, type Tx } from "@/lib/actions/as-user";
import { checkRateLimits, RATE_LIMITS } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/auth/session";
import {
  batchIdSchema,
  markReadSchema,
  MAX_REMIND_DAYS,
  MIN_REMIND_MINUTES,
  noticeIdSchema,
  REMIND_MINUTES,
  sendNoticeSchema,
  TOMORROW_MORNING,
  type RemindOption,
} from "./schemas";

function refresh() {
  revalidatePath("/", "layout");
}

/**
 * Sends a notice to one member or to everyone else in the household (ADR-060),
 * then pushes it to their devices. Sending the same batch twice is a no-op.
 */
export async function sendNotice(input: unknown): Promise<ActionResult<{ recipients: number; pushed: number }>> {
  const parsed = sendNoticeSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { batchId, householdId, to, body, remind, remindIn, remindAt: localAt } = parsed.data;
  if (remind && remindIn === "custom" && !localAt) return fail("invalid_input");
  const user = await getCurrentUser();
  if (!user) return fail("unauthorized");
  const limited = await checkRateLimits([{ key: `notice:hour:${user.id}`, rule: RATE_LIMITS.noticePerUserHour }]);
  if (!limited.allowed) return fail("rate_limited", { retryAfterSeconds: limited.retryAfterSeconds });

  const result = await asUser("notices", async (tx, me) => {
    const [already] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(householdNotices)
      .where(eq(householdNotices.batchId, batchId));
    if ((already?.n ?? 0) > 0) return { recipients: [] as string[], duplicate: true, count: already!.n };
    // Members are visible to fellow members only, so this also checks the caller belongs here.
    const members = await tx
      .select({ userId: householdMembers.userId })
      .from(householdMembers)
      .where(eq(householdMembers.householdId, householdId));
    if (!members.some((m) => m.userId === me.id)) throw new ActionError("forbidden");
    const others = members.map((m) => m.userId).filter((id) => id !== me.id);
    const recipients = to === "all" ? others : others.filter((id) => id === to);
    if (recipients.length === 0) throw new ActionError(to === "all" ? "no_recipients" : "invalid_input");
    const remindAt = remind ? await reminderTime(tx, householdId, remindIn, localAt) : null;
    await tx.insert(householdNotices).values(
      recipients.map((recipientId) => ({
        householdId,
        batchId,
        recipientId,
        toAll: to === "all",
        body,
        // The database keeps it between 15 minutes and 7 days from now.
        remindAt,
      })),
    );
    return { recipients, duplicate: false, count: recipients.length };
  });
  if (!result.ok) return result;
  refresh();
  if (result.data.duplicate) return ok({ recipients: result.data.count, pushed: 0 });
  const pushed = await notifyNotice({
    householdId,
    senderId: user.id,
    batchId,
    recipients: result.data.recipients,
    body,
  });
  return ok({ recipients: result.data.count, pushed });
}

/**
 * When "remind if not seen" goes out. Times of day are read in the household
 * time zone (Postgres converts them). A chosen time sooner than 15 minutes or
 * later than a week is refused, so the sender is never surprised.
 */
async function reminderTime(tx: Tx, householdId: string, option: RemindOption, localAt?: string): Promise<Date> {
  const [hh] = await tx
    .select({ timezone: households.timezone })
    .from(households)
    .where(eq(households.id, householdId));
  if (!hh) throw new ActionError("forbidden");
  const [row] = await tx.execute<{ at: string; ok: boolean }>(
    option === "custom"
      ? sql`select to_json(t.at) #>> '{}' as at,
               t.at >= now() + make_interval(mins => ${MIN_REMIND_MINUTES - 1})
               and t.at <= now() + make_interval(days => ${MAX_REMIND_DAYS}) as ok
            from (select (${localAt!}::timestamp at time zone ${hh.timezone}) as at) t`
      : option === "tomorrow"
        ? sql`select to_json(((now() at time zone ${hh.timezone})::date + 1 + ${TOMORROW_MORNING}::time) at time zone ${hh.timezone}) #>> '{}' as at, true as ok`
        : sql`select to_json(now() + make_interval(mins => ${REMIND_MINUTES[option]})) #>> '{}' as at, true as ok`,
  );
  if (!row?.ok) throw new ActionError("invalid_reminder_time");
  return new Date(row.at);
}

/** Marks the reader's notices as read: the given ones, or all of them in the household. */
export async function markNoticesRead(input: unknown): Promise<ActionResult> {
  const parsed = markReadSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, ids } = parsed.data;
  if (ids?.length === 0) return ok();
  const result = await asUser("notices", async (tx, me) => {
    await tx
      .update(householdNotices)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(householdNotices.householdId, householdId),
          eq(householdNotices.recipientId, me.id),
          isNull(householdNotices.readAt),
          ids ? inArray(householdNotices.id, ids) : undefined,
        ),
      );
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Clears a notice from the reader's own list. */
export async function deleteNotice(input: unknown): Promise<ActionResult> {
  const parsed = noticeIdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("notices", async (tx, me) => {
    const deleted = await tx
      .delete(householdNotices)
      .where(and(eq(householdNotices.id, parsed.data.id), eq(householdNotices.recipientId, me.id)))
      .returning({ id: householdNotices.id });
    if (deleted.length === 0) throw new ActionError("not_found");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Takes back a notice the reader sent, for every recipient. */
export async function unsendNotice(input: unknown): Promise<ActionResult> {
  const parsed = batchIdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("notices", async (tx, me) => {
    const deleted = await tx
      .delete(householdNotices)
      .where(and(eq(householdNotices.batchId, parsed.data.batchId), eq(householdNotices.senderId, me.id)))
      .returning({ id: householdNotices.id });
    if (deleted.length === 0) throw new ActionError("not_found");
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}
