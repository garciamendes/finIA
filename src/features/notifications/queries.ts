import "server-only";
import { eq, sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import { notificationPreferences, pushSubscriptions } from "@/db/schema";
import { DEFAULT_PREFERENCES, type Preferences } from "@/lib/push/message";

export async function getNotificationSettings(
  claims: JwtClaims,
): Promise<{ preferences: Preferences; devices: number }> {
  return withRls(claims, async (tx) => {
    const [prefs] = await tx
      .select()
      .from(notificationPreferences)
      .where(eq(notificationPreferences.userId, claims.sub));
    const [count] = await tx.select({ n: sql<number>`count(*)::int` }).from(pushSubscriptions);
    const preferences = prefs
      ? {
          bills: prefs.bills,
          budgets: prefs.budgets,
          invites: prefs.invites,
          goals: prefs.goals,
          weekly: prefs.weekly,
          subscriptions: prefs.subscriptions,
          incomes: prefs.incomes,
          notices: prefs.notices,
          payments: prefs.payments,
        }
      : DEFAULT_PREFERENCES;
    return { preferences, devices: count?.n ?? 0 };
  });
}
