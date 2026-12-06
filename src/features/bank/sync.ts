import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db, withRls } from "@/db/client";
import { bankAccountLinks, bankConnections, householdMembers } from "@/db/schema";
import { commitRows, prepareRows } from "@/features/import/core";
import { bankTarget, connectionApiKey, readBankRows } from "./connection";
import { bankSyncConfigured } from "./crypto";
import { BankError } from "./pluggy";

/**
 * Daily automatic import (ADR-051): for each member who turned it on, reads
 * new lines of every linked account and imports the ones that are clearly new
 * (same rules as the import review; possible duplicates are left out), with
 * the suggested categories. Runs as that member under RLS. Returns how many
 * entries were created.
 */
export async function autoImportBankLines(): Promise<number> {
  if (!bankSyncConfigured()) return 0;
  const connections = await db()
    .select({
      id: bankConnections.id,
      householdId: bankConnections.householdId,
      userId: bankConnections.userId,
      clientId: bankConnections.clientId,
      clientSecretEnc: bankConnections.clientSecretEnc,
    })
    .from(bankConnections)
    .innerJoin(
      householdMembers,
      and(
        eq(householdMembers.householdId, bankConnections.householdId),
        eq(householdMembers.userId, bankConnections.userId),
      ),
    )
    .where(eq(bankConnections.autoImport, true));
  if (connections.length === 0) return 0;
  const links = await db()
    .select({ connectionId: bankAccountLinks.connectionId, accountId: bankAccountLinks.accountId })
    .from(bankAccountLinks)
    .where(
      inArray(
        bankAccountLinks.connectionId,
        connections.map((c) => c.id),
      ),
    );

  let created = 0;
  for (const connection of connections) {
    // A trusted server job acting for the member who turned it on.
    const claims = { sub: connection.userId, role: "authenticated", aal: "aal2" };
    let lastError: string | null = null;
    try {
      const apiKey = await connectionApiKey(connection);
      for (const { accountId } of links.filter((l) => l.connectionId === connection.id)) {
        const target = await withRls(claims, (tx) => bankTarget(tx, connection.householdId, accountId));
        if (!target) continue;
        const { rows } = await readBankRows(target, apiKey);
        created += await withRls(claims, async (tx) => {
          const now = new Date();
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
                fileName: `Open Finance · ${target.link.label}`.slice(0, 200),
                rows: chosen,
              });
              return result.imported;
            }
          }
          await tx.update(bankAccountLinks).set({ lastSyncedAt: now }).where(eq(bankAccountLinks.id, target.link.id));
          return 0;
        });
      }
    } catch (error) {
      lastError = error instanceof BankError ? error.code : "unexpected";
      if (!(error instanceof BankError)) console.error("[bank] automatic import failed", error);
    }
    await db()
      .update(bankConnections)
      .set({ lastSyncedAt: new Date(), lastError })
      .where(eq(bankConnections.id, connection.id));
  }
  return created;
}
