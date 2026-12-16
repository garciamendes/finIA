import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { bankAccountLinks, bankConnections, households } from "@/db/schema";
import type { Tx } from "@/lib/actions/as-user";
import { addDays, todayIn } from "@/lib/dates";
import { currencyDigits } from "@/lib/money";
import { decryptSecret } from "./crypto";
import { BankError, pluggyAccount, pluggyApiKey, pluggyTransactions } from "./pluggy";
import { bankBalance, FIRST_SYNC_DAYS, SYNC_OVERLAP_DAYS, toImportRows } from "./rows";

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

/** Prefix of the file name of imports the app made by itself (no review). */
export const AUTO_IMPORT_PREFIX = "Open Finance (auto) · ";

export type LinkBalance = { balanceMinor: number; limitMinor: number | null };

/**
 * What the bank reports for a linked account now (ADR-063), or null when it
 * gave nothing usable. Calls the provider, so run it outside a transaction.
 * Never throws: a missing balance must not stop the entries from coming in.
 */
export async function readBankBalance(target: BankTarget, apiKey: string): Promise<LinkBalance | null> {
  try {
    const account = await pluggyAccount(apiKey, target.link.providerAccountId);
    return bankBalance(account.kind, account.balance, currencyDigits(target.household.currency));
  } catch (error) {
    if (!(error instanceof BankError)) console.error("[bank] balance read failed", error);
    return null;
  }
}

/**
 * Makes the linked account show `balance` by moving its initial balance
 * (`public.apply_bank_balance`). Runs in a savepoint and never throws, so the
 * import in the same transaction stays. Returns whether it was applied.
 */
export async function applyBankBalance(tx: Tx, linkId: string, balance: LinkBalance): Promise<boolean> {
  try {
    await tx.transaction((sp) =>
      sp.execute(sql`select public.apply_bank_balance(${linkId}, ${balance.balanceMinor}, ${balance.limitMinor})`),
    );
    return true;
  } catch (error) {
    console.error("[bank] applying the bank balance failed", error);
    return false;
  }
}

/**
 * After the member saved lines read from the bank into a linked account,
 * applies the last bank balance again, since it already counted them.
 */
export async function reapplyBankBalance(tx: Tx, householdId: string, accountId: string): Promise<void> {
  const target = await bankTarget(tx, householdId, accountId);
  const balanceMinor = target?.link.bankBalanceMinor;
  if (!target || balanceMinor === null || balanceMinor === undefined) return;
  await applyBankBalance(tx, target.link.id, { balanceMinor, limitMinor: null });
}
