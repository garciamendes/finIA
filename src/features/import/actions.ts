"use server";

import { and, between, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { categories, importBatches, merchantCategoryMap, transactions } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { addDays } from "@/lib/dates";
import { markDuplicates, DUPLICATE_WINDOW_DAYS, type DuplicateStatus } from "./duplicates";
import { merchantKey } from "./merchant";
import { commitImportSchema, importBatchIdSchema, prepareImportSchema } from "./schemas";
import { historyMap, suggestCategory, type Suggestion } from "./suggest";

export type PreparedImport = { statuses: DuplicateStatus[]; suggestions: Suggestion[] };

/**
 * Checks parsed statement lines against the account (duplicates) and
 * suggests a category for each. Nothing is written.
 */
export async function prepareImport(input: unknown): Promise<ActionResult<PreparedImport>> {
  const parsed = prepareImportSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, accountId, rows } = parsed.data;
  const dates = rows.map((r) => r.date).sort();
  const from = addDays(dates[0]!, -DUPLICATE_WINDOW_DAYS);
  const to = addDays(dates[dates.length - 1]!, DUPLICATE_WINDOW_DAYS);
  const externalIds = [...new Set(rows.map((r) => r.externalId))];

  return asUser("import", async (tx) => {
    const [existing, byExternal, cats, learned, past] = await Promise.all([
      tx
        .select({
          id: transactions.id,
          date: transactions.occurredOn,
          amountMinor: transactions.amountMinor,
          type: transactions.type,
          accountId: transactions.accountId,
          externalId: transactions.externalId,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.householdId, householdId),
            sql`(${transactions.accountId} = ${accountId} or ${transactions.toAccountId} = ${accountId})`,
            isNull(transactions.deletedAt),
            between(transactions.occurredOn, from, to),
          ),
        ),
      tx
        .select({
          id: transactions.id,
          date: transactions.occurredOn,
          amountMinor: transactions.amountMinor,
          type: transactions.type,
          accountId: transactions.accountId,
          externalId: transactions.externalId,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.householdId, householdId),
            eq(transactions.accountId, accountId),
            isNull(transactions.deletedAt),
            inArray(transactions.externalId, externalIds),
          ),
        ),
      tx
        .select({ id: categories.id, name: categories.name, kind: categories.kind, archivedAt: categories.archivedAt })
        .from(categories)
        .where(eq(categories.householdId, householdId)),
      tx
        .select({
          merchant: merchantCategoryMap.merchant,
          kind: merchantCategoryMap.kind,
          categoryId: merchantCategoryMap.categoryId,
        })
        .from(merchantCategoryMap)
        .where(eq(merchantCategoryMap.householdId, householdId)),
      tx
        .select({ description: transactions.description, kind: transactions.type, categoryId: transactions.categoryId })
        .from(transactions)
        .where(
          and(
            eq(transactions.householdId, householdId),
            isNull(transactions.deletedAt),
            isNotNull(transactions.categoryId),
            isNotNull(transactions.description),
          ),
        )
        .orderBy(desc(transactions.occurredOn))
        .limit(3000),
    ]);

    // Signed from the account's point of view: transfers out are negative, in are positive.
    const signed = (e: (typeof existing)[number]) => ({
      id: e.id,
      date: e.date,
      externalId: e.externalId,
      amountMinor:
        e.type === "income" || (e.type === "transfer" && e.accountId !== accountId) ? e.amountMinor : -e.amountMinor,
    });
    const all = new Map([...existing, ...byExternal].map((e) => [e.id, signed(e)]));
    const statuses = markDuplicates(rows, [...all.values()]);

    const ctx = {
      categories: cats.map((c) => ({ id: c.id, name: c.name, kind: c.kind, archived: c.archivedAt !== null })),
      learned: new Map(learned.map((l) => [`${l.kind}:${l.merchant}`, l.categoryId])),
      history: historyMap(
        past
          .filter((p): p is typeof p & { kind: "expense" | "income" } => p.kind !== "transfer")
          .map((p) => ({ description: p.description, kind: p.kind, categoryId: p.categoryId })),
      ),
    };
    const suggestions = rows.map((r) => suggestCategory(r.description, r.amountMinor < 0 ? "expense" : "income", ctx));
    return { statuses, suggestions };
  });
}

export type ImportResult = { batchId: string; imported: number; skipped: number };

/**
 * Creates the chosen lines as entries in one transaction. Lines whose bank id
 * is already in the account are skipped (so a double submit or a re-import is
 * harmless). Chosen categories are remembered per merchant for next time.
 */
export async function commitImport(input: unknown): Promise<ActionResult<ImportResult>> {
  const parsed = commitImportSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { id, householdId, accountId, source, fileName, rows } = parsed.data;

  const result = await asUser("import", async (tx): Promise<ImportResult> => {
    // One import per account at a time, so the duplicate check below holds.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${accountId}))`);
    const [already] = await tx.select({ id: importBatches.id }).from(importBatches).where(eq(importBatches.id, id));
    if (already) {
      const [count] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(transactions)
        .where(eq(transactions.importBatchId, id));
      return { batchId: id, imported: count?.n ?? 0, skipped: 0 };
    }

    const known = new Set(
      (
        await tx
          .select({ externalId: transactions.externalId })
          .from(transactions)
          .where(
            and(
              eq(transactions.accountId, accountId),
              isNull(transactions.deletedAt),
              inArray(transactions.externalId, [...new Set(rows.map((r) => r.externalId))]),
            ),
          )
      ).map((r) => r.externalId),
    );
    const seen = new Set<string>();
    const fresh = rows.filter((r) => {
      if (known.has(r.externalId) || seen.has(r.externalId)) return false;
      seen.add(r.externalId);
      return true;
    });
    if (fresh.length === 0) throw new ActionError("invalid_input");

    await tx.insert(importBatches).values({
      id,
      householdId,
      accountId,
      source,
      fileName,
      importedCount: fresh.length,
      skippedCount: rows.length - fresh.length,
    });
    for (let i = 0; i < fresh.length; i += 500) {
      await tx.insert(transactions).values(
        fresh.slice(i, i + 500).map((r) => ({
          householdId,
          accountId,
          type: r.amountMinor < 0 ? ("expense" as const) : ("income" as const),
          amountMinor: Math.abs(r.amountMinor),
          categoryId: r.categoryId,
          occurredOn: r.date,
          description: r.description || null,
          importBatchId: id,
          externalId: r.externalId,
        })),
      );
    }

    // Learn merchant → category from what was chosen.
    const learned = new Map<
      string,
      { merchant: string; kind: "expense" | "income"; categoryId: string; hits: number }
    >();
    for (const r of fresh) {
      if (!r.categoryId) continue;
      const merchant = merchantKey(r.description);
      if (!merchant) continue;
      const kind = r.amountMinor < 0 ? "expense" : "income";
      const key = `${kind}:${merchant}`;
      const entry = learned.get(key);
      if (entry && entry.categoryId === r.categoryId) entry.hits++;
      else if (!entry) learned.set(key, { merchant, kind, categoryId: r.categoryId, hits: 1 });
    }
    if (learned.size > 0) {
      await tx
        .insert(merchantCategoryMap)
        .values([...learned.values()].map((l) => ({ householdId, ...l })))
        .onConflictDoUpdate({
          target: [merchantCategoryMap.householdId, merchantCategoryMap.merchant, merchantCategoryMap.kind],
          set: {
            categoryId: sql`excluded.category_id`,
            hits: sql`case when ${merchantCategoryMap.categoryId} = excluded.category_id then ${merchantCategoryMap.hits} + excluded.hits else excluded.hits end`,
          },
        });
    }
    return { batchId: id, imported: fresh.length, skipped: rows.length - fresh.length };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

/** Removes every entry an import created (soft delete) and marks it undone. */
export async function undoImport(input: unknown): Promise<ActionResult<{ removed: number }>> {
  const parsed = importBatchIdSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("import", async (tx) => {
    const batch = await tx
      .update(importBatches)
      .set({ undoneAt: new Date() })
      .where(and(eq(importBatches.id, parsed.data.id), isNull(importBatches.undoneAt)))
      .returning({ id: importBatches.id });
    if (!batch[0]) throw new ActionError("forbidden");
    const removed = await tx
      .update(transactions)
      .set({ deletedAt: new Date() })
      .where(and(eq(transactions.importBatchId, parsed.data.id), isNull(transactions.deletedAt)))
      .returning({ id: transactions.id });
    return { removed: removed.length };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result.ok ? ok(result.data) : result;
}
