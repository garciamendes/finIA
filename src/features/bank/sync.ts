import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import { db, withRls } from "@/db/client";
import { bankAccountLinks, bankConnections, householdMembers } from "@/db/schema";
import { commitRows, prepareRows } from "@/features/import/core";
import {
  applyBankBalance,
  AUTO_IMPORT_PREFIX,
  bankTarget,
  connectionApiKey,
  readBankBalance,
  readBankRows,
} from "./connection";
import { bankSyncConfigured } from "./crypto";
import { BankError } from "./pluggy";

/** Opening the app syncs the member's bank at most this often (ADR-063). */
export const OPEN_SYNC_MINUTES = 30;

type SyncConnection = {
  id: string;
  householdId: string;
  userId: string;
  clientId: string;
  clientSecretEnc: string;
  autoImport: boolean;
};

const connectionColumns = {
  id: bankConnections.id,
  householdId: bankConnections.householdId,
  userId: bankConnections.userId,
  clientId: bankConnections.clientId,
  clientSecretEnc: bankConnections.clientSecretEnc,
  autoImport: bankConnections.autoImport,
};

/**
 * Syncs one member's connection, acting as that member under RLS. For every
 * linked account: when automatic import is on, imports the new lines that are
 * clearly new (same rules as the import review; possible duplicates are left
 * out) with the suggested categories (ADR-056); then makes the account's
 * balance match the bank (ADR-063). Returns how many entries were created.
 */
async function syncConnection(connection: SyncConnection): Promise<number> {
  // A trusted server job acting for the member who owns the connection.
  const claims = { sub: connection.userId, role: "authenticated", aal: "aal2" };
  let created = 0;
  let lastError: string | null = null;
  try {
    const links = await db()
      .select({ accountId: bankAccountLinks.accountId })
      .from(bankAccountLinks)
      .where(eq(bankAccountLinks.connectionId, connection.id));
    if (links.length > 0) {
      const apiKey = await connectionApiKey(connection);
      for (const { accountId } of links) {
        const target = await withRls(claims, (tx) => bankTarget(tx, connection.householdId, accountId));
        if (!target) continue;
        const [lines, balance] = await Promise.all([
          connection.autoImport ? readBankRows(target, apiKey) : null,
          readBankBalance(target, apiKey),
        ]);
        created += await withRls(claims, async (tx) => {
          let imported = 0;
          if (lines) {
            const { rows } = lines;
            if (rows.length > 0) {
              const prepared = await prepareRows(tx, connection.householdId, accountId, rows);
              const chosen = rows
                .map((r, i) => ({ ...r, categoryId: prepared.suggestions[i]?.categoryId ?? null }))
                .filter((_, i) => prepared.statuses[i]?.kind === "new");
              if (chosen.length > 0) {
                const result = await commitRows(tx, {
                  id: randomUUID(),
                  householdId: connection.householdId,
                  accountId,
                  source: "bank",
                  fileName: `${AUTO_IMPORT_PREFIX}${target.link.label}`.slice(0, 200),
                  rows: chosen,
                });
                imported = result.imported;
              }
            }
            await tx
              .update(bankAccountLinks)
              .set({ lastSyncedAt: new Date() })
              .where(eq(bankAccountLinks.id, target.link.id));
          }
          if (balance) await applyBankBalance(tx, target.link.id, balance);
          return imported;
        });
      }
    }
  } catch (error) {
    lastError = error instanceof BankError ? error.code : "unexpected";
    if (!(error instanceof BankError)) console.error("[bank] sync failed", error);
  }
  await db()
    .update(bankConnections)
    .set({ lastSyncedAt: new Date(), lastError })
    .where(eq(bankConnections.id, connection.id));
  return created;
}

/**
 * Scheduled sync (daily cron, and hourly from Supabase pg_cron through
 * /api/cron/bank): every member's connection, while they are still in the
 * household. Returns how many entries were created.
 */
export async function syncAllBanks(): Promise<number> {
  if (!bankSyncConfigured()) return 0;
  const connections = await db()
    .select(connectionColumns)
    .from(bankConnections)
    .innerJoin(
      householdMembers,
      and(
        eq(householdMembers.householdId, bankConnections.householdId),
        eq(householdMembers.userId, bankConnections.userId),
      ),
    );
  let created = 0;
  for (const connection of connections) created += await syncConnection(connection);
  return created;
}

/**
 * Syncs the member's own connection in a household now. Unless `force`, only
 * when the last sync is older than `OPEN_SYNC_MINUTES` (the slot is claimed
 * atomically, so parallel calls do not sync twice). Returns how many entries
 * were created, or null when nothing ran.
 */
export async function syncMyBank(
  userId: string,
  householdId: string,
  opts: { force?: boolean } = {},
): Promise<number | null> {
  if (!bankSyncConfigured()) return null;
  const mine = and(eq(bankConnections.householdId, householdId), eq(bankConnections.userId, userId));
  const [connection] = await db()
    .update(bankConnections)
    .set({ lastSyncedAt: new Date() })
    .where(
      opts.force
        ? mine
        : and(
            mine,
            or(
              isNull(bankConnections.lastSyncedAt),
              lt(bankConnections.lastSyncedAt, sql`now() - make_interval(mins => ${OPEN_SYNC_MINUTES})`),
            ),
          ),
    )
    .returning(connectionColumns);
  if (!connection) return null;
  const [member] = await db()
    .select({ userId: householdMembers.userId })
    .from(householdMembers)
    .where(and(eq(householdMembers.householdId, householdId), eq(householdMembers.userId, userId)));
  if (!member) return null;
  return syncConnection(connection);
}
