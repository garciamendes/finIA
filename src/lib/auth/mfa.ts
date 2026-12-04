import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db, type JwtClaims } from "@/db/client";
import { mfaRecoveryCodes } from "@/db/schema";
import { generateRecoveryCodes, hashRecoveryCode, isRecoveryCodeShape } from "./recovery-codes";

/**
 * Two-step verification (TOTP) rules, ADR-046.
 *
 * A session needs the second step when the user has a verified authenticator app
 * and the session is still at AAL1, unless it was opened with a passkey: Face ID /
 * Touch ID already proves possession of the device plus a biometric, so asking for
 * an app code on top would only add friction.
 *
 * Supabase does not know about this exemption, so it is enforced in app code
 * (`getCurrentUser`), which every page, Server Action and route handler goes
 * through. The browser never talks to Supabase directly (ADR-004).
 */

type AmrEntry = { method?: string };

export function sessionAal(claims: JwtClaims): "aal1" | "aal2" {
  return claims.aal === "aal2" ? "aal2" : "aal1";
}

export function openedWithPasskey(claims: JwtClaims): boolean {
  const amr = Array.isArray(claims.amr) ? (claims.amr as AmrEntry[]) : [];
  return amr.some((entry) => entry?.method === "passkey");
}

/** Pure part of the rule, unit-tested. */
export function secondStepRequired(claims: JwtClaims, hasTotp: boolean): boolean {
  if (!hasTotp) return false;
  if (sessionAal(claims) === "aal2") return false;
  return !openedWithPasskey(claims);
}

/** Reads auth.mfa_factors through the privileged connection (source of truth, not the cookie). */
export async function hasVerifiedTotp(userId: string): Promise<boolean> {
  const rows = await db().execute<{ exists: boolean }>(
    sql`select exists (
      select 1 from auth.mfa_factors
      where user_id = ${userId} and factor_type = 'totp' and status = 'verified'
    ) as "exists"`,
  );
  return Boolean(rows[0]?.exists);
}

export async function needsSecondStep(claims: JwtClaims): Promise<boolean> {
  // Cheap checks first: most requests never touch the database here.
  if (sessionAal(claims) === "aal2" || openedWithPasskey(claims)) return false;
  return secondStepRequired(claims, await hasVerifiedTotp(claims.sub));
}

/** Replaces the user's recovery codes and returns the new plaintext codes (shown once). */
export async function replaceRecoveryCodes(userId: string): Promise<string[]> {
  const codes = generateRecoveryCodes();
  await db().transaction(async (tx) => {
    await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
    await tx.insert(mfaRecoveryCodes).values(codes.map((code) => ({ userId, codeHash: hashRecoveryCode(code) })));
  });
  return codes;
}

export async function remainingRecoveryCodes(userId: string): Promise<number> {
  const rows = await db()
    .select({ count: sql<number>`count(*)::int` })
    .from(mfaRecoveryCodes)
    .where(and(eq(mfaRecoveryCodes.userId, userId), isNull(mfaRecoveryCodes.usedAt)));
  return rows[0]?.count ?? 0;
}

/**
 * Spends one recovery code. On success two-step verification is switched off
 * (the TOTP factors and the other codes are removed), so the user gets in with
 * the current AAL1 session and is asked to set it up again.
 */
export async function redeemRecoveryCode(userId: string, input: string): Promise<boolean> {
  if (!isRecoveryCodeShape(input)) return false;
  return db().transaction(async (tx) => {
    const used = await tx
      .update(mfaRecoveryCodes)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(mfaRecoveryCodes.userId, userId),
          eq(mfaRecoveryCodes.codeHash, hashRecoveryCode(input)),
          isNull(mfaRecoveryCodes.usedAt),
        ),
      )
      .returning({ id: mfaRecoveryCodes.id });
    if (used.length === 0) return false;
    await tx.execute(sql`delete from auth.mfa_factors where user_id = ${userId} and factor_type = 'totp'`);
    await tx.delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
    return true;
  });
}

export async function deleteRecoveryCodes(userId: string): Promise<void> {
  await db().delete(mfaRecoveryCodes).where(eq(mfaRecoveryCodes.userId, userId));
}
