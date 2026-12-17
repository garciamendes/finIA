"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { bankAccountLinks, bankConnections } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { getCurrentUser } from "@/lib/auth/session";
import { checkRateLimits, RATE_LIMITS } from "@/lib/rate-limit";
import type { ImportRow } from "@/features/import/types";
import {
  applyBankBalance,
  bankTarget,
  connectionApiKey,
  myConnection,
  readBankBalance,
  readBankRows,
} from "./connection";
import { bankSyncConfigured, decryptSecret, encryptSecret } from "./crypto";
import { BankError, pluggyAccounts, pluggyApiKey } from "./pluggy";
import { syncMyBank } from "./sync";
import { fetchBankRowsSchema, householdOnlySchema, linkBankAccountSchema, saveBankConnectionSchema } from "./schemas";

async function limited(): Promise<ActionResult<never> | null> {
  if (!bankSyncConfigured()) return fail("bank_disabled");
  const user = await getCurrentUser();
  if (!user) return fail("unauthorized");
  const limit = await checkRateLimits([{ key: `bank:user:${user.id}`, rule: RATE_LIMITS.bankPerUserHour }]);
  return limit.allowed ? null : fail("rate_limited", { retryAfterSeconds: limit.retryAfterSeconds });
}

function bankFailure(error: unknown): ActionResult<never> {
  if (error instanceof BankError) return fail(error.code);
  throw error;
}

/**
 * Saves the member's Pluggy credentials and connection ids after checking
 * them with Pluggy (each id must list its accounts).
 */
export async function saveBankConnection(input: unknown): Promise<ActionResult<void>> {
  const parsed = saveBankConnectionSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const blocked = await limited();
  if (blocked) return blocked;
  const { householdId, clientId, clientSecret, itemIds, autoImport } = parsed.data;

  const existing = await asUser("bank", (tx) => myConnection(tx, householdId));
  if (!existing.ok) return existing;
  const secret = clientSecret || (existing.data ? decryptSecret(existing.data.clientSecretEnc) : null);
  if (!secret) return fail("invalid_input");

  try {
    const apiKey = await pluggyApiKey(clientId, secret);
    for (const itemId of itemIds) await pluggyAccounts(apiKey, itemId);
  } catch (error) {
    return bankFailure(error);
  }

  const values = { clientId, clientSecretEnc: encryptSecret(secret), itemIds, autoImport, lastError: null };
  const result = await asUser("bank", async (tx, user) => {
    if (existing.data) {
      await tx.update(bankConnections).set(values).where(eq(bankConnections.id, existing.data.id));
    } else {
      await tx.insert(bankConnections).values({ householdId, userId: user.id, ...values });
    }
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

/** Turns the daily automatic import on or off. */
export async function setBankAutoImport(input: unknown): Promise<ActionResult<void>> {
  const parsed = householdOnlySchema.extend({ autoImport: saveBankConnectionSchema.shape.autoImport }).safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("bank", async (tx) => {
    const updated = await tx
      .update(bankConnections)
      .set({ autoImport: parsed.data.autoImport })
      .where(eq(bankConnections.householdId, parsed.data.householdId))
      .returning({ id: bankConnections.id });
    if (!updated[0]) throw new ActionError("not_found");
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

/** Forgets the member's credentials and links. Entries already imported stay. */
export async function deleteBankConnection(input: unknown): Promise<ActionResult<void>> {
  const parsed = householdOnlySchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("bank", async (tx) => {
    await tx.delete(bankConnections).where(eq(bankConnections.householdId, parsed.data.householdId));
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

/** Points a bank account at a ByeMoney account, or unlinks it (`accountId: null`). */
export async function linkBankAccount(input: unknown): Promise<ActionResult<void>> {
  const parsed = linkBankAccountSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, providerAccountId, accountId, label } = parsed.data;
  const result = await asUser("bank", async (tx) => {
    const connection = await myConnection(tx, householdId);
    if (!connection) throw new ActionError("not_found");
    await tx
      .delete(bankAccountLinks)
      .where(
        and(
          eq(bankAccountLinks.connectionId, connection.id),
          eq(bankAccountLinks.providerAccountId, providerAccountId),
        ),
      );
    if (!accountId) return;
    // One bank account per ByeMoney account: linking moves it.
    await tx
      .delete(bankAccountLinks)
      .where(and(eq(bankAccountLinks.connectionId, connection.id), eq(bankAccountLinks.accountId, accountId)));
    await tx
      .insert(bankAccountLinks)
      .values({ householdId, connectionId: connection.id, providerAccountId, accountId, label });
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

/**
 * Reads new lines from the bank for a linked account. Nothing is written:
 * the import screen reviews them like a statement file.
 */
export async function fetchBankRows(
  input: unknown,
): Promise<ActionResult<{ rows: ImportRow[]; invalid: number; label: string }>> {
  const parsed = fetchBankRowsSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const blocked = await limited();
  if (blocked) return blocked;
  const target = await asUser("bank", (tx) => bankTarget(tx, parsed.data.householdId, parsed.data.accountId));
  if (!target.ok) return target;
  if (!target.data) return fail("bank_not_linked");
  let read: Awaited<ReturnType<typeof readBankRows>>;
  let balance: Awaited<ReturnType<typeof readBankBalance>> = null;
  try {
    const apiKey = await connectionApiKey(target.data.connection);
    [read, balance] = await Promise.all([readBankRows(target.data, apiKey), readBankBalance(target.data, apiKey)]);
  } catch (error) {
    return bankFailure(error);
  }
  // The balance follows the bank now; saving the reviewed lines applies it
  // again (commitImport), so they are not counted twice (ADR-063).
  if (balance) {
    const link = target.data.link;
    const applied = await asUser("bank", (tx) => applyBankBalance(tx, link.id, balance));
    if (applied.ok && applied.data) revalidatePath("/", "layout");
  }
  return ok({ rows: read.rows, invalid: read.invalid, label: target.data.link.label });
}

/**
 * Syncs the member's bank now (Settings → Bank): new lines when automatic
 * import is on, and the balance of every linked account.
 */
export async function syncBankNow(input: unknown): Promise<ActionResult<{ imported: number }>> {
  const parsed = householdOnlySchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const blocked = await limited();
  if (blocked) return blocked;
  const user = await getCurrentUser();
  if (!user) return fail("unauthorized");
  const imported = await syncMyBank(user.id, parsed.data.householdId, { force: true });
  if (imported === null) return fail("not_found");
  revalidatePath("/", "layout");
  return ok({ imported });
}
