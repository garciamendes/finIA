import { daysBetween } from "@/lib/dates";
import type { ImportRow } from "./types";

export type ExistingEntry = { id: string; date: string; amountMinor: number; externalId: string | null };

export type DuplicateStatus =
  | { kind: "new" }
  /** Same bank id already imported: skipped. */
  | { kind: "exact"; matchId: string }
  /** Same amount within a few days of an existing entry: unchecked by default. */
  | { kind: "possible"; matchId: string };

export const DUPLICATE_WINDOW_DAYS = 3;

/**
 * Marks each statement line against entries already in the account. Matches
 * are one-to-one, so two identical coffees on the statement only match two
 * existing coffees. Exact bank ids win; then the closest date with the same
 * signed amount within ±3 days.
 */
export function markDuplicates(rows: ImportRow[], existing: ExistingEntry[]): DuplicateStatus[] {
  const used = new Set<string>();
  const byExternal = new Map<string, ExistingEntry>();
  for (const e of existing) if (e.externalId && !byExternal.has(e.externalId)) byExternal.set(e.externalId, e);

  const result: DuplicateStatus[] = rows.map((row) => {
    const hit = byExternal.get(row.externalId);
    if (hit && !used.has(hit.id)) {
      used.add(hit.id);
      return { kind: "exact", matchId: hit.id };
    }
    return { kind: "new" };
  });

  rows.forEach((row, i) => {
    if (result[i]!.kind !== "new") return;
    let best: ExistingEntry | null = null;
    let bestGap = Infinity;
    for (const e of existing) {
      if (used.has(e.id) || e.amountMinor !== row.amountMinor) continue;
      const gap = Math.abs(daysBetween(e.date, row.date));
      if (gap <= DUPLICATE_WINDOW_DAYS && gap < bestGap) {
        best = e;
        bestGap = gap;
      }
    }
    if (best) {
      used.add(best.id);
      result[i] = { kind: "possible", matchId: best.id };
    }
  });
  return result;
}
