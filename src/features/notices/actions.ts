"use server";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { householdMembers, householdNotices } from "@/db/schema";
import { notifyNotice } from "@/features/notifications/events";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { checkRateLimits, RATE_LIMITS } from "@/lib/rate-limit";
import { getCurrentUser } from "@/lib/auth/session";
import { batchIdSchema, markReadSchema, noticeIdSchema, sendNoticeSchema } from "./schemas";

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
  const { batchId, householdId, to, body, remind } = parsed.data;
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
    await tx.insert(householdNotices).values(
      recipients.map((recipientId) => ({
        householdId,
        batchId,
        recipientId,
        toAll: to === "all",
        body,
        // Any value asks for a reminder; the database sets it to four hours from now.
        remindAt: remind ? new Date() : null,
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
