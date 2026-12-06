import "server-only";
import { and, eq } from "drizzle-orm";
import { bankAccountLinks, bankConnections, households } from "@/db/schema";
import type { Tx } from "@/lib/actions/as-user";
import { addDays, todayIn } from "@/lib/dates";
import { currencyDigits } from "@/lib/money";
import { decryptSecret } from "./crypto";
import { BankError, pluggyApiKey, pluggyTransactions } from "./pluggy";
import { FIRST_SYNC_DAYS, SYNC_OVERLAP_DAYS, toImportRows } from "./rows";

/** The caller's connection in a household (RLS: only their own is visible). */
export async function myConnection(tx: Tx, householdId: string) {
  const [row] = await tx.select().from(bankConnections).where(eq(bankConnections.householdId, householdId));
  return row ?? null;
}

/** API key for a saved connection. */
export async function connectionApiKey(connection: { clientId: string; clientSecretEnc: string }) {
  const secret = decryptSecret(connection.clientSecretEnc);
  if (!secret) throw new BankError("bank_auth");
  return pluggyApiKey(connection.clientId, secret);
}

export type BankTarget = NonNullable<Awaited<ReturnType<typeof bankTarget>>>;

/** The caller's link for `accountId`, with what is needed to read the bank. */
export async function bankTarget(tx: Tx, householdId: string, accountId: string) {
  const connection = await myConnection(tx, householdId);
  if (!connection) return null;
  const [link] = await tx
    .select()
    .from(bankAccountLinks)
    .where(and(eq(bankAccountLinks.connectionId, connection.id), eq(bankAccountLinks.accountId, accountId)));
  if (!link) return null;
  const [household] = await tx
    .select({ timezone: households.timezone, currency: households.currency })
    .from(households)
    .where(eq(households.id, householdId));
  if (!household) return null;
  return { connection, link, household };
}

/**
 * Reads the bank lines of a linked account since its last sync, with a few
 * days of overlap (the import skips what is already there). Calls the
 * provider, so run it outside a database transaction.
 */
export async function readBankRows(target: BankTarget, apiKey?: string) {
  const { connection, link, household } = target;
  const today = todayIn(household.timezone);
  const from = link.lastSyncedAt
    ? addDays(todayIn(household.timezone, link.lastSyncedAt), -SYNC_OVERLAP_DAYS)
    : addDays(today, -FIRST_SYNC_DAYS);
  const key = apiKey ?? (await connectionApiKey(connection));
  const lines = await pluggyTransactions(key, link.providerAccountId, from, today);
  return toImportRows(lines, { timeZone: household.timezone, digits: currencyDigits(household.currency), today });
}
