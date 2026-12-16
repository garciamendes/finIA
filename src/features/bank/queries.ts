import "server-only";
import { eq } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";
import { bankAccountLinks, bankConnections } from "@/db/schema";
import { bankSyncConfigured } from "./crypto";

/** The member's own connection and links in a household (null when bank sync is off or not set up). */
export async function getMyBankConnection(claims: JwtClaims, householdId: string) {
  if (!bankSyncConfigured()) return null;
  return withRls(claims, async (tx) => {
    const [connection] = await tx
      .select({
        id: bankConnections.id,
        clientId: bankConnections.clientId,
        itemIds: bankConnections.itemIds,
        autoImport: bankConnections.autoImport,
        lastSyncedAt: bankConnections.lastSyncedAt,
        lastError: bankConnections.lastError,
      })
      .from(bankConnections)
      .where(eq(bankConnections.householdId, householdId));
    if (!connection) return null;
    const links = await tx
      .select({
        providerAccountId: bankAccountLinks.providerAccountId,
        accountId: bankAccountLinks.accountId,
        label: bankAccountLinks.label,
        lastSyncedAt: bankAccountLinks.lastSyncedAt,
        bankBalanceMinor: bankAccountLinks.bankBalanceMinor,
        bankBalanceAt: bankAccountLinks.bankBalanceAt,
      })
      .from(bankAccountLinks)
      .where(eq(bankAccountLinks.connectionId, connection.id));
    return { ...connection, links };
  });
}
