import "server-only";
import { sql } from "drizzle-orm";
import { withRls, type JwtClaims } from "@/db/client";

export type ImportBatchSummary = {
  id: string;
  accountName: string;
  source: "csv" | "ofx";
  fileName: string;
  importedCount: number;
  skippedCount: number;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  undone: boolean;
};

/** The latest imports in the household, newest first. */
export async function listImportBatches(
  claims: JwtClaims,
  householdId: string,
  limit = 10,
): Promise<ImportBatchSummary[]> {
  const rows = await withRls(claims, (tx) =>
    tx.execute<{
      id: string;
      account_name: string;
      source: "csv" | "ofx";
      file_name: string;
      imported_count: number;
      skipped_count: number;
      created_by: string | null;
      created_by_name: string | null;
      created_at: string;
      undone_at: string | null;
    }>(sql`
      select b.id, a.name as account_name, b.source, b.file_name, b.imported_count, b.skipped_count,
             b.created_by, coalesce(p.display_name, p.email) as created_by_name,
             b.created_at::text as created_at, b.undone_at::text as undone_at
      from public.import_batches b
      join public.accounts a on a.id = b.account_id
      left join public.profiles p on p.id = b.created_by
      where b.household_id = ${householdId}
      order by b.created_at desc
      limit ${limit}
    `),
  );
  return rows.map((r) => ({
    id: r.id,
    accountName: r.account_name,
    source: r.source,
    fileName: r.file_name,
    importedCount: r.imported_count,
    skippedCount: r.skipped_count,
    createdBy: r.created_by,
    createdByName: r.created_by_name,
    createdAt: r.created_at,
    undone: r.undone_at !== null,
  }));
}
