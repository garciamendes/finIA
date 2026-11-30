import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { cache } from "react";
import { withRls, type JwtClaims } from "@/db/client";
import { auditLog, householdMembers, households, invites, profiles } from "@/db/schema";
import type { CurrentUser } from "@/lib/auth/session";
import type { Role } from "@/lib/permissions/capabilities";
import { hashInviteToken, inviteState, isWellFormedToken, type InviteState } from "./invite-token";

export type HouseholdSummary = {
  id: string;
  name: string;
  currency: string;
  timezone: string;
  role: Role;
};

export type MemberRow = {
  userId: string;
  role: Role;
  joinedAt: Date;
  displayName: string | null;
  email: string;
};

export type InviteRow = {
  id: string;
  role: "member" | "viewer";
  label: string | null;
  createdAt: Date;
  expiresAt: Date;
  state: InviteState;
  usedByName: string | null;
  usedAt: Date | null;
};

export type AuditRow = {
  id: string;
  action: string;
  createdAt: Date;
  actorName: string | null;
  targetName: string | null;
  metadata: Record<string, unknown>;
};

/** All households of the user (RLS returns only memberships of the caller). */
export async function listMyHouseholds(claims: JwtClaims): Promise<HouseholdSummary[]> {
  return withRls(claims, (tx) =>
    tx
      .select({
        id: households.id,
        name: households.name,
        currency: households.currency,
        timezone: households.timezone,
        role: householdMembers.role,
      })
      .from(householdMembers)
      .innerJoin(households, eq(households.id, householdMembers.householdId))
      .where(eq(householdMembers.userId, claims.sub))
      .orderBy(asc(householdMembers.joinedAt)),
  );
}

/**
 * The household the app is showing: the profile's current household when the
 * user still belongs to it, otherwise the first one they joined.
 */
export const getCurrentHousehold = cache(
  async (user: CurrentUser): Promise<{ current: HouseholdSummary | null; all: HouseholdSummary[] }> => {
    const [all, [profile]] = await Promise.all([
      listMyHouseholds(user.claims),
      withRls(user.claims, (tx) =>
        tx.select({ currentHouseholdId: profiles.currentHouseholdId }).from(profiles).where(eq(profiles.id, user.id)),
      ),
    ]);
    const current = all.find((h) => h.id === profile?.currentHouseholdId) ?? all[0] ?? null;
    return { current, all };
  },
);

export async function listMembers(claims: JwtClaims, householdId: string): Promise<MemberRow[]> {
  const rows = await withRls(claims, (tx) =>
    tx
      .select({
        userId: householdMembers.userId,
        role: householdMembers.role,
        joinedAt: householdMembers.joinedAt,
        displayName: profiles.displayName,
        email: profiles.email,
      })
      .from(householdMembers)
      .innerJoin(profiles, eq(profiles.id, householdMembers.userId))
      .where(eq(householdMembers.householdId, householdId))
      .orderBy(
        sql`case ${householdMembers.role} when 'owner' then 0 when 'member' then 1 else 2 end`,
        asc(householdMembers.joinedAt),
      ),
  );
  return rows;
}

export async function listInvites(claims: JwtClaims, householdId: string): Promise<InviteRow[]> {
  const usedBy = alias(profiles, "used_by_profile");
  const rows = await withRls(claims, (tx) =>
    tx
      .select({
        id: invites.id,
        role: invites.role,
        label: invites.label,
        createdAt: invites.createdAt,
        expiresAt: invites.expiresAt,
        usedAt: invites.usedAt,
        revokedAt: invites.revokedAt,
        usedByName: sql<string | null>`coalesce(${usedBy.displayName}, ${usedBy.email})`,
      })
      .from(invites)
      .leftJoin(usedBy, eq(usedBy.id, invites.usedBy))
      .where(eq(invites.householdId, householdId))
      .orderBy(desc(invites.createdAt))
      .limit(50),
  );
  const now = new Date();
  return rows.map(({ revokedAt, ...row }) => ({
    ...row,
    state: inviteState({ usedAt: row.usedAt, revokedAt, expiresAt: row.expiresAt }, now),
  }));
}

export async function listAuditLog(claims: JwtClaims, householdId: string, limit = 100): Promise<AuditRow[]> {
  const actor = alias(profiles, "actor_profile");
  const target = alias(profiles, "target_profile");
  return withRls(claims, (tx) =>
    tx
      .select({
        id: auditLog.id,
        action: auditLog.action,
        createdAt: auditLog.createdAt,
        metadata: auditLog.metadata,
        actorName: sql<string | null>`coalesce(${actor.displayName}, ${actor.email})`,
        targetName: sql<string | null>`coalesce(${target.displayName}, ${target.email})`,
      })
      .from(auditLog)
      .leftJoin(actor, eq(actor.id, auditLog.actorId))
      .leftJoin(target, eq(target.id, auditLog.targetUserId))
      .where(and(eq(auditLog.householdId, householdId)))
      .orderBy(desc(auditLog.createdAt))
      .limit(limit),
  );
}

export type InvitePreview = {
  status: "valid" | "already_member" | "revoked" | "used" | "expired" | "not_found";
  householdId: string | null;
  householdName: string | null;
  role: "member" | "viewer" | null;
  invitedBy: string | null;
  expiresAt: Date | null;
};

/** What the invite page shows before the user accepts. Never reveals other households' data. */
export async function previewInvite(claims: JwtClaims, token: string): Promise<InvitePreview> {
  const notFound: InvitePreview = {
    status: "not_found",
    householdId: null,
    householdName: null,
    role: null,
    invitedBy: null,
    expiresAt: null,
  };
  if (!isWellFormedToken(token)) return notFound;
  const [row] = await withRls(claims, (tx) =>
    tx.execute<{
      status: InvitePreview["status"];
      household_id: string | null;
      household_name: string | null;
      role: "member" | "viewer" | null;
      invited_by: string | null;
      expires_at: string | null;
    }>(sql`select * from public.preview_invite(${hashInviteToken(token)})`),
  );
  if (!row) return notFound;
  return {
    status: row.status,
    householdId: row.household_id,
    householdName: row.household_name,
    role: row.role,
    invitedBy: row.invited_by,
    expiresAt: row.expires_at ? new Date(row.expires_at) : null,
  };
}
