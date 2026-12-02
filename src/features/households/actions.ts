"use server";

import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { after } from "next/server";
import { households, profiles } from "@/db/schema";
import { notifyInviteAccepted } from "@/features/notifications/events";
import { asUser as runAsUser, type Tx } from "@/lib/actions/as-user";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { getCurrentUser, type CurrentUser } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";
import { checkRateLimits, clientIp, RATE_LIMITS } from "@/lib/rate-limit";
import { generateInviteToken, hashInviteToken, inviteExpiry } from "./invite-token";
import {
  createInviteSchema,
  deleteHouseholdSchema,
  householdFieldsSchema,
  householdIdSchema,
  inviteIdSchema,
  inviteTokenSchema,
  memberRoleSchema,
  memberSchema,
  updateHouseholdSchema,
} from "./schemas";

function asUser<T>(fn: (tx: Tx, user: CurrentUser) => Promise<T>) {
  return runAsUser("households", fn);
}

function refresh() {
  revalidatePath("/", "layout");
}

export async function createHousehold(input: {
  name: string;
  currency: string;
  timezone: string;
}): Promise<ActionResult<{ householdId: string }>> {
  const parsed = householdFieldsSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { name, currency, timezone } = parsed.data;
  // Default categories are created in the language the person is using now.
  const locale = await getLocale();
  const result = await asUser(async (tx) => {
    const [row] = await tx.execute<{ id: string }>(
      sql`select public.create_household(${name}, ${currency}, ${timezone}, ${locale}) as id`,
    );
    return { householdId: row!.id };
  });
  if (result.ok) refresh();
  return result;
}

export async function updateHousehold(input: {
  householdId: string;
  name: string;
  currency: string;
  timezone: string;
}): Promise<ActionResult> {
  const parsed = updateHouseholdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, ...values } = parsed.data;
  const result = await asUser(async (tx) => {
    const updated = await tx
      .update(households)
      .set(values)
      .where(eq(households.id, householdId))
      .returning({ id: households.id });
    // RLS silently filters rows the caller may not update.
    if (updated.length === 0) throw Object.assign(new Error("forbidden"), { code: "42501" });
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

export async function switchHousehold(input: { householdId: string }): Promise<ActionResult> {
  const parsed = householdIdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser((tx, user) =>
    tx.update(profiles).set({ currentHouseholdId: parsed.data.householdId }).where(eq(profiles.id, user.id)),
  );
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Creates an invite link. The raw token is returned once and never stored. */
export async function createInvite(input: {
  householdId: string;
  role: string;
  label?: string;
  ttlDays: number;
}): Promise<ActionResult<{ url: string; expiresAt: string }>> {
  const parsed = createInviteSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, role, label, ttlDays } = parsed.data;
  const { token, tokenHash } = generateInviteToken();
  const expiresAt = inviteExpiry(ttlDays);
  const result = await asUser(async (tx) => {
    await tx.execute(
      sql`select public.create_invite(${householdId}::uuid, ${role}, ${tokenHash}, ${expiresAt.toISOString()}::timestamptz, ${label ?? null})`,
    );
  });
  if (!result.ok) return result;
  refresh();
  return ok({ url: `${publicEnv().NEXT_PUBLIC_SITE_URL}/invite/${token}`, expiresAt: expiresAt.toISOString() });
}

export async function revokeInvite(input: { inviteId: string }): Promise<ActionResult> {
  const parsed = inviteIdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser(async (tx) => {
    await tx.execute(sql`select public.revoke_invite(${parsed.data.inviteId}::uuid)`);
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

export type InviteStatus = "valid" | "joined" | "already_member" | "revoked" | "used" | "expired" | "not_found";

export async function acceptInvite(input: {
  token: string;
}): Promise<ActionResult<{ status: InviteStatus; householdId: string | null }>> {
  const parsed = inviteTokenSchema.safeParse(input);
  if (!parsed.success) return ok({ status: "not_found", householdId: null });

  const user = await getCurrentUser();
  if (!user) return fail("unauthorized");
  const limit = await checkRateLimits([
    { key: `invite:accept:user:${user.id}`, rule: RATE_LIMITS.inviteAcceptPerUser },
    { key: `invite:accept:ip:${await clientIp()}`, rule: RATE_LIMITS.inviteAcceptPerIp },
  ]);
  if (!limit.allowed) return fail("rate_limited", { retryAfterSeconds: limit.retryAfterSeconds });

  const tokenHash = hashInviteToken(parsed.data.token);
  const result = await asUser(async (tx) => {
    const [row] = await tx.execute<{ status: InviteStatus; household_id: string | null }>(
      sql`select status, household_id from public.accept_invite(${tokenHash})`,
    );
    return { status: row!.status, householdId: row!.household_id };
  });
  if (result.ok && result.data.status === "joined" && result.data.householdId) {
    const householdId = result.data.householdId;
    after(() => notifyInviteAccepted(householdId, user.id));
  }
  if (result.ok && (result.data.status === "joined" || result.data.status === "already_member")) {
    if (result.data.status === "already_member" && result.data.householdId) {
      await switchHousehold({ householdId: result.data.householdId });
    }
    refresh();
  }
  return result;
}

export async function changeMemberRole(input: {
  householdId: string;
  userId: string;
  role: string;
}): Promise<ActionResult> {
  const parsed = memberRoleSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, userId, role } = parsed.data;
  const result = await asUser(async (tx) => {
    await tx.execute(sql`select public.change_member_role(${householdId}::uuid, ${userId}::uuid, ${role})`);
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

export async function removeMember(input: { householdId: string; userId: string }): Promise<ActionResult> {
  const parsed = memberSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, userId } = parsed.data;
  const result = await asUser(async (tx) => {
    await tx.execute(sql`select public.remove_member(${householdId}::uuid, ${userId}::uuid)`);
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

export async function transferOwnership(input: { householdId: string; userId: string }): Promise<ActionResult> {
  const parsed = memberSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, userId } = parsed.data;
  const result = await asUser(async (tx) => {
    await tx.execute(sql`select public.transfer_ownership(${householdId}::uuid, ${userId}::uuid)`);
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

export async function leaveHousehold(input: { householdId: string }): Promise<ActionResult> {
  const parsed = householdIdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser(async (tx) => {
    await tx.execute(sql`select public.leave_household(${parsed.data.householdId}::uuid)`);
  });
  if (result.ok) refresh();
  return result.ok ? ok() : result;
}

/** Deletes the household after the owner types its exact name. */
export async function deleteHousehold(input: { householdId: string; confirmName: string }): Promise<ActionResult> {
  const parsed = deleteHouseholdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, confirmName } = parsed.data;
  const result = await asUser(async (tx) => {
    const [row] = await tx.select({ name: households.name }).from(households).where(eq(households.id, householdId));
    if (!row) throw Object.assign(new Error("not_found"), { code: "P0002" });
    if (row.name.trim() !== confirmName.trim()) return "mismatch" as const;
    await tx.execute(sql`select public.delete_household(${householdId}::uuid)`);
    return "deleted" as const;
  });
  if (!result.ok) return result;
  if (result.data === "mismatch") return fail("confirmation_mismatch");
  refresh();
  return ok();
}
