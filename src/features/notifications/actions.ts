"use server";

import { eq, sql } from "drizzle-orm";
import { getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { z } from "zod";
import { notificationPreferences, pushSubscriptions } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { deliver, pushConfigured } from "@/lib/push/send";
import { getMyProfile } from "@/features/profile/queries";
import { preferencesSchema, pushSubscriptionSchema } from "./schemas";

/** Saves this browser's push endpoint for the signed-in user. */
export async function savePushSubscription(input: unknown): Promise<ActionResult> {
  const parsed = pushSubscriptionSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const userAgent = (await headers()).get("user-agent")?.slice(0, 200) ?? null;
  const { endpoint, keys } = parsed.data;
  const result = await asUser("push", async (tx) => {
    await tx.execute(
      sql`select public.save_push_subscription(${endpoint}, ${keys.p256dh}, ${keys.auth}, ${userAgent})`,
    );
  });
  return result.ok ? ok() : result;
}

/** Forgets this browser's endpoint (turning notifications off on this device). */
export async function deletePushSubscription(input: unknown): Promise<ActionResult> {
  const parsed = z.object({ endpoint: z.string().max(1000) }).safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("push", async (tx) => {
    await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, parsed.data.endpoint));
  });
  return result.ok ? ok() : result;
}

export async function updateNotificationPreferences(input: unknown): Promise<ActionResult> {
  const parsed = preferencesSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("push", async (tx, user) => {
    await tx
      .insert(notificationPreferences)
      .values({ userId: user.id, ...parsed.data })
      .onConflictDoUpdate({ target: notificationPreferences.userId, set: parsed.data });
  });
  return result.ok ? ok() : result;
}

/** Sends a test notification to every device of the signed-in user. */
export async function sendTestPush(): Promise<ActionResult<{ sent: number }>> {
  if (!pushConfigured()) return fail("unexpected");
  const result = await asUser("push", async (tx, user) => {
    const subs = await tx
      .select({
        id: pushSubscriptions.id,
        userId: pushSubscriptions.userId,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
      })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, user.id));
    if (subs.length === 0) throw new ActionError("not_found");
    return { subs, user };
  });
  if (!result.ok) return result;
  const profile = await getMyProfile(result.data.user.claims);
  const locale = profile?.locale ?? "en";
  const t = await getTranslations({ locale, namespace: "push" });
  const sent = await deliver(result.data.subs, {
    title: t("testTitle"),
    body: t("testBody"),
    url: `/${locale}/settings/notifications`,
    tag: "test",
  });
  return ok({ sent });
}
