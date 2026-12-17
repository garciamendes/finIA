import "server-only";
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { withRls } from "@/db/client";
import { categories, merchantCategoryMap, transactions } from "@/db/schema";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { historyMap, type SuggestContext } from "@/features/import/suggest";
import { redact } from "@/lib/ai/redact";
import { getCurrentHousehold } from "@/features/households/queries";
import type { ActionErrorCode } from "@/lib/action-result";
import { AiError, generate, requireAi, withAi, type AiContext } from "@/lib/ai/server";
import { getCurrentUser, type CurrentUser } from "@/lib/auth/session";
import { addDays, dayToDate, todayIn } from "@/lib/dates";
import { currencyDigits } from "@/lib/money";
import { can } from "@/lib/permissions/capabilities";
import {
  editedAmount,
  entryModelSchema,
  pickEditTarget,
  refList,
  resolveEntry,
  type CategoryOption,
  type EntryCommand,
  type EntryProposal,
  type ResolveContext,
} from "./entry";
import { parseEntryLocally } from "./local-entry";
import { spokenNumbersToDigits } from "./spoken-numbers";
import { entryPrompt } from "./prompts";

/** How far back a voice edit looks for the entry it names. */
const EDIT_LOOKBACK_DAYS = 120;

/** Categories, accounts and the learned/past merchant maps, as the user can see them. */
export async function entryContext(ctx: AiContext): Promise<ResolveContext & { categoryList: CategoryOption[] }> {
  const hh = ctx.household.id;
  const [rows, accounts] = await Promise.all([
    withRls(ctx.user.claims, async (tx) =>
      Promise.all([
        tx
          .select({
            id: categories.id,
            name: categories.name,
            kind: categories.kind,
            parentId: categories.parentId,
            archivedAt: categories.archivedAt,
          })
          .from(categories)
          .where(eq(categories.householdId, hh)),
        tx
          .select({
            merchant: merchantCategoryMap.merchant,
            kind: merchantCategoryMap.kind,
            categoryId: merchantCategoryMap.categoryId,
          })
          .from(merchantCategoryMap)
          .where(eq(merchantCategoryMap.householdId, hh)),
        tx
          .select({
            description: transactions.description,
            kind: transactions.type,
            categoryId: transactions.categoryId,
          })
          .from(transactions)
          .where(
            and(
              eq(transactions.householdId, hh),
              isNull(transactions.deletedAt),
              isNotNull(transactions.categoryId),
              isNotNull(transactions.description),
            ),
          )
          .orderBy(desc(transactions.occurredOn))
          .limit(2000),
      ]),
    ),
    listAccounts(ctx.user.claims, hh),
  ]);
  const [cats, learned, past] = rows;
  const names = new Map(cats.map((c) => [c.id, c.name]));
  const active = cats.filter((c) => c.archivedAt === null);
  const categoryList: CategoryOption[] = active.map((c) => ({
    id: c.id,
    name: c.name,
    kind: c.kind,
    parentName: c.parentId ? (names.get(c.parentId) ?? null) : null,
  }));
  const suggest: SuggestContext = {
    categories: cats.map((c) => ({ id: c.id, name: c.name, kind: c.kind, archived: c.archivedAt !== null })),
    learned: new Map(learned.map((l) => [`${l.kind}:${l.merchant}`, l.categoryId])),
    history: historyMap(
      past
        .filter((p): p is typeof p & { kind: "expense" | "income" } => p.kind !== "transfer")
        .map((p) => ({ description: p.description, kind: p.kind, categoryId: p.categoryId })),
    ),
  };
  return {
    today: todayIn(ctx.household.timezone),
    digits: currencyDigits(ctx.household.currency),
    categories: refList(categoryList, "c").byRef,
    accounts: refList(
      usableAccounts(accounts, ctx.user.id).map((a) => ({ id: a.id, name: a.name, type: a.type })),
      "a",
    ).byRef,
    suggest,
    categoryList,
  };
}

export function categoryLines(byRef: Map<string, CategoryOption>, kinds: Array<"expense" | "income">) {
  return [...byRef.entries()]
    .filter(([, c]) => kinds.includes(c.kind))
    .map(([ref, c]) => `${ref}: ${c.kind} / ${c.parentName ? `${c.parentName} > ` : ""}${c.name}`)
    .join("\n");
}

/**
 * The entry a "set"/"increase" command changes: the latest matching one this
 * member may edit. Split and installment entries are left out, because their
 * amount is tied to shares or to a plan.
 */
export async function findEditTarget(ctx: AiContext, proposal: EntryProposal, today: string) {
  const mineOnly = !can(ctx.household.role, "transactions.edit_any");
  const rows = await withRls(ctx.user.claims, (tx) =>
    tx
      .select({
        id: transactions.id,
        type: transactions.type,
        description: transactions.description,
        amountMinor: transactions.amountMinor,
        occurredOn: transactions.occurredOn,
        isTab: sql<boolean>`exists (select 1 from public.transaction_items i where i.transaction_id = ${transactions.id})`,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.householdId, ctx.household.id),
          isNull(transactions.deletedAt),
          inArray(transactions.type, ["expense", "income"]),
          gte(transactions.occurredOn, addDays(today, -EDIT_LOOKBACK_DAYS)),
          isNull(transactions.splitMode),
          isNull(transactions.installmentPlanId),
          isNotNull(transactions.description),
          mineOnly ? eq(transactions.createdBy, ctx.user.id) : undefined,
        ),
      )
      .orderBy(desc(transactions.occurredOn), desc(transactions.createdAt))
      .limit(300),
  );
  return pickEditTarget(rows, proposal.type, proposal.description);
}

/**
 * The open running tab (ADR-057) a plain "padaria 30" belongs to: an unpaid
 * tab whose name matches, the one due soonest. RLS hides others' private tabs.
 */
export async function findOpenTab(ctx: AiContext, description: string) {
  const mineOnly = !can(ctx.household.role, "transactions.edit_any");
  const rows = await withRls(ctx.user.claims, (tx) =>
    tx
      .select({
        id: transactions.id,
        type: transactions.type,
        description: transactions.description,
        amountMinor: transactions.amountMinor,
        occurredOn: transactions.occurredOn,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.householdId, ctx.household.id),
          eq(transactions.type, "expense"),
          isNull(transactions.deletedAt),
          isNull(transactions.paidOn),
          isNotNull(transactions.description),
          sql`exists (select 1 from public.transaction_items i where i.transaction_id = ${transactions.id})`,
          mineOnly ? eq(transactions.createdBy, ctx.user.id) : undefined,
        ),
      )
      .orderBy(asc(transactions.occurredOn), asc(transactions.createdAt))
      .limit(50),
  );
  return pickEditTarget(rows, "expense", description);
}

/**
 * A plain expense a new "padaria 30" could be added to as a running tab: the
 * latest one this month with a matching name that is not paid, not a tab yet,
 * not split and not an installment (ADR-057).
 */
export async function findTabCandidate(ctx: AiContext, description: string, day: string) {
  const mineOnly = !can(ctx.household.role, "transactions.edit_any");
  const monthStart = `${day.slice(0, 7)}-01`;
  const rows = await withRls(ctx.user.claims, (tx) =>
    tx
      .select({
        id: transactions.id,
        type: transactions.type,
        description: transactions.description,
        amountMinor: transactions.amountMinor,
        occurredOn: transactions.occurredOn,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.householdId, ctx.household.id),
          eq(transactions.type, "expense"),
          isNull(transactions.deletedAt),
          isNull(transactions.paidOn),
          isNull(transactions.splitMode),
          isNull(transactions.installmentPlanId),
          isNotNull(transactions.description),
          gte(transactions.occurredOn, monthStart),
          sql`${transactions.occurredOn} < (${monthStart}::date + interval '1 month')`,
          sql`not exists (select 1 from public.transaction_items i where i.transaction_id = ${transactions.id})`,
          mineOnly ? eq(transactions.createdBy, ctx.user.id) : undefined,
        ),
      )
      .orderBy(desc(transactions.occurredOn), desc(transactions.createdAt))
      .limit(100),
  );
  return pickEditTarget(rows, "expense", description);
}

/** AI errors after which a short note is still read without the model. */
const LOCAL_FALLBACK: ActionErrorCode[] = ["ai_unavailable", "ai_disabled", "ai_limit"];

/**
 * Who may add entries from a note, and whether the model may be used. Notes
 * are read without AI when it is off, not configured or over its cap (ADR-058).
 */
export async function entryAccess(as?: {
  user: CurrentUser;
  householdId: string;
}): Promise<
  { ok: true; ctx: AiContext; ai: boolean } | { ok: false; error: ActionErrorCode; retryAfterSeconds?: number }
> {
  const access = await requireAi("entry", "transactions.create", as);
  if (access.ok) return { ok: true, ctx: access.ctx, ai: true };
  if (!LOCAL_FALLBACK.includes(access.error)) return access;
  const user = as?.user ?? (await getCurrentUser());
  if (!user) return { ok: false, error: "unauthorized" };
  const { current, all } = await getCurrentHousehold(user);
  const household = as ? all.find((h) => h.id === as.householdId) : current;
  if (!household || !can(household.role, "transactions.create")) return { ok: false, error: "forbidden" };
  return { ok: true, ctx: { user, household, feature: "entry" }, ai: false };
}

/** Text → proposal, with the model when allowed and without it as a fallback. */
export async function readEntry(
  access: { ctx: AiContext; ai: boolean },
  text: string,
  locale: string,
): Promise<{ ok: true; data: EntryCommand } | { ok: false; error: ActionErrorCode }> {
  if (access.ai) {
    const viaAi = await withAi(() => proposeEntry(access.ctx, text, locale, "ai"));
    // The API being down or the model not getting it: try the plain reading before giving up.
    if (viaAi.ok || (viaAi.error !== "ai_unavailable" && viaAi.error !== "ai_failed")) return viaAi;
  }
  return withAi(() => proposeEntry(access.ctx, text, locale, "local"));
}

/** Text → proposal (and the entry to edit, if any). Throws AiError. */
export async function proposeEntry(
  ctx: AiContext,
  rawText: string,
  locale: string,
  mode: "ai" | "local" = "ai",
): Promise<EntryCommand> {
  const data = await entryContext(ctx);
  // Without the model, amounts dictated as words ("padaria trinta") are read as digits first.
  const text = mode === "local" ? spokenNumbersToDigits(redact(rawText)) : redact(rawText);
  const weekday = new Intl.DateTimeFormat("en", { weekday: "long", timeZone: "UTC" }).format(dayToDate(data.today));
  const out =
    mode === "local"
      ? parseEntryLocally(text)
      : await generate(ctx, entryModelSchema, {
          system: entryPrompt(locale, data.today, weekday),
          maxTokens: 1024,
          messages: [
            {
              role: "user",
              content: `Categories:\n${categoryLines(data.categories, ["expense", "income"])}\n\nAccounts:\n${[
                ...data.accounts.entries(),
              ]
                .map(([ref, a]) => `${ref}: ${a.name}`)
                .join("\n")}\n\nNote: ${text}`,
            },
          ],
        });
  const resolved = resolveEntry(text, out, data);
  if (!resolved.ok) throw new AiError("ai_failed");
  const proposal = resolved.proposal;
  if (proposal.action === "add") {
    // "padaria 30" with the bakery tab open is one more purchase on it, not a new entry.
    const tab = proposal.type === "expense" ? await findOpenTab(ctx, proposal.description) : null;
    const toMinor = tab ? editedAmount("increase", tab.amountMinor, proposal.amountMinor) : null;
    if (!tab || toMinor === null) {
      // No tab, but this month's "Padaria" is still open: ask before turning it into one.
      const plain =
        proposal.type === "expense" && !tab
          ? await findTabCandidate(ctx, proposal.description, proposal.occurredOn)
          : null;
      const total = plain ? editedAmount("increase", plain.amountMinor, proposal.amountMinor) : null;
      if (!plain || total === null) return { ...proposal, edit: null };
      return {
        ...proposal,
        action: "increase",
        edit: {
          transactionId: plain.id,
          description: plain.description ?? proposal.description,
          occurredOn: plain.occurredOn,
          type: "expense",
          fromMinor: plain.amountMinor,
          toMinor: total,
          tab: { purchaseOn: proposal.occurredOn, convert: true },
        },
      };
    }
    return {
      ...proposal,
      action: "increase",
      edit: {
        transactionId: tab.id,
        description: tab.description ?? proposal.description,
        occurredOn: tab.occurredOn,
        type: "expense",
        fromMinor: tab.amountMinor,
        toMinor,
        tab: { purchaseOn: proposal.occurredOn },
      },
    };
  }
  const target = await findEditTarget(ctx, proposal, data.today);
  const toMinor = target ? editedAmount(proposal.action, target.amountMinor, proposal.amountMinor) : null;
  // Nothing to edit (or an impossible amount): offer it as a new entry instead.
  if (!target || toMinor === null) return { ...proposal, action: "add", edit: null };
  return {
    ...proposal,
    edit: {
      transactionId: target.id,
      description: target.description ?? proposal.description,
      occurredOn: target.occurredOn,
      type: proposal.type,
      fromMinor: target.amountMinor,
      toMinor,
      tab: target.isTab ? { purchaseOn: proposal.occurredOn } : null,
    },
  };
}
