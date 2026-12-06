"use server";

import type Anthropic from "@anthropic-ai/sdk";
import { and, between, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { withRls } from "@/db/client";
import { categories, merchantCategoryMap, profiles, transactions } from "@/db/schema";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { historyMap, type SuggestContext } from "@/features/import/suggest";
import { loadInsights } from "@/features/insights/queries";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { unverifiedNumbers } from "@/lib/ai/numbers";
import { redact, redactField } from "@/lib/ai/redact";
import { AiError, callModel, generate, requireAi, withAi, type AiContext } from "@/lib/ai/server";
import { getCurrentUser } from "@/lib/auth/session";
import { addDays, dayToDate, todayIn } from "@/lib/dates";
import { currencyDigits, formatMoney } from "@/lib/money";
import { CHAT_TOOLS, runTool, ToolInputError, type ToolContext } from "./chat-tools";
import { loadAnomalies, loadMonthFacts, summaryMonths } from "./data";
import {
  entryModelSchema,
  receiptModelSchema,
  refList,
  resolveEntry,
  resolveReceipt,
  type CategoryOption,
  type EntryProposal,
  type ReceiptProposal,
  type ResolveContext,
} from "./entry";
import { explainAnomalyFacts, explainSimulationFacts } from "./explain";
import { categorizePrompt, chatPrompt, entryPrompt, explainPrompt, receiptPrompt, summaryPrompt } from "./prompts";
import {
  aiSwitchSchema,
  anomalyKeySchema,
  categorizeInputSchema,
  categorizeModelSchema,
  chatInputSchema,
  entryTextSchema,
  explainModelSchema,
  simulationInputSchema,
  summaryInputSchema,
  summaryModelSchema,
  type Explanation,
  type SummaryText,
} from "./schemas";
import { simulate } from "./simulate";
import { factsForModel } from "./summary";

type Fail = { ok: false; error: Parameters<typeof fail>[0]; retryAfterSeconds?: number };

/** Turns off/on every AI feature for the signed-in user. */
export async function setAiEnabled(input: unknown): Promise<ActionResult> {
  const parsed = aiSwitchSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const user = await getCurrentUser();
  if (!user) return fail("unauthorized");
  try {
    await withRls(user.claims, (tx) =>
      tx.update(profiles).set({ aiEnabled: parsed.data.enabled }).where(eq(profiles.id, user.id)),
    );
  } catch (error) {
    console.error("[ai] switch failed", error);
    return fail("unexpected");
  }
  revalidatePath("/", "layout");
  return ok();
}

/** Categories, accounts and the learned/past merchant maps, as the user can see them. */
async function entryContext(ctx: AiContext): Promise<ResolveContext & { categoryList: CategoryOption[] }> {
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

function categoryLines(byRef: Map<string, CategoryOption>, kinds: Array<"expense" | "income">) {
  return [...byRef.entries()]
    .filter(([, c]) => kinds.includes(c.kind))
    .map(([ref, c]) => `${ref}: ${c.kind} / ${c.parentName ? `${c.parentName} > ` : ""}${c.name}`)
    .join("\n");
}

/** "gastei 45 no mercado ontem" → a proposal the user confirms. Nothing is saved here. */
export async function parseEntryText(input: unknown): Promise<ActionResult<EntryProposal>> {
  const parsed = entryTextSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const access = await requireAi("entry", "transactions.create");
  if (!access.ok) return access as Fail;
  const { ctx } = access;
  const locale = await getLocale();
  const result = await withAi(async () => {
    const data = await entryContext(ctx);
    const text = redact(parsed.data.text);
    const weekday = new Intl.DateTimeFormat("en", { weekday: "long", timeZone: "UTC" }).format(dayToDate(data.today));
    const out = await generate(ctx, entryModelSchema, {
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
    return resolved.proposal;
  });
  return result.ok ? ok(result.data) : fail(result.error);
}

const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
type ReceiptMime = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";

function sniffReceipt(bytes: Uint8Array): ReceiptMime | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  const ascii = (a: number, b: number) => String.fromCharCode(...bytes.subarray(a, b));
  if (bytes.length > 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (bytes.length > 5 && ascii(0, 5) === "%PDF-") return "application/pdf";
  return null;
}

/** The receipt as a content block: images as `image`, PDFs (NF-e, e-mailed invoices, Pix proofs) as `document`. */
function receiptBlock(bytes: Uint8Array, mediaType: ReceiptMime): Anthropic.ContentBlockParam {
  const data = Buffer.from(bytes).toString("base64");
  return mediaType === "application/pdf"
    ? { type: "document", source: { type: "base64", media_type: mediaType, data } }
    : { type: "image", source: { type: "base64", media_type: mediaType, data } };
}

/** How many days around the receipt date an expense with the same total counts as "maybe already entered". */
const DUPLICATE_WINDOW_DAYS = 3;

async function findPossibleDuplicate(ctx: AiContext, proposal: ReceiptProposal) {
  const [row] = await withRls(ctx.user.claims, (tx) =>
    tx
      .select({ description: transactions.description, occurredOn: transactions.occurredOn })
      .from(transactions)
      .where(
        and(
          eq(transactions.householdId, ctx.household.id),
          eq(transactions.type, "expense"),
          eq(transactions.amountMinor, proposal.totalMinor),
          isNull(transactions.deletedAt),
          between(
            transactions.occurredOn,
            addDays(proposal.occurredOn, -DUPLICATE_WINDOW_DAYS),
            addDays(proposal.occurredOn, DUPLICATE_WINDOW_DAYS),
          ),
        ),
      )
      .orderBy(desc(transactions.occurredOn))
      .limit(1),
  );
  return row ?? null;
}

/**
 * Reads a receipt: a photo (JPEG/PNG/WebP; the client converts HEIC) or a PDF,
 * up to 5 MB. Nothing is saved here.
 */
export async function readReceipt(formData: FormData): Promise<ActionResult<ReceiptProposal>> {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0 || file.size > MAX_RECEIPT_BYTES) return fail("invalid_input");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mediaType = sniffReceipt(bytes);
  if (!mediaType) return fail("invalid_input");
  const access = await requireAi("receipt", "transactions.create");
  if (!access.ok) return access as Fail;
  const { ctx } = access;
  const locale = await getLocale();
  const result = await withAi(async () => {
    const data = await entryContext(ctx);
    const accountLines = [...data.accounts.entries()].map(([ref, a]) => `${ref}: ${a.name}`).join("\n");
    const out = await generate(ctx, receiptModelSchema, {
      system: receiptPrompt(locale, data.today),
      maxTokens: 4096,
      messages: [
        {
          role: "user",
          content: [
            receiptBlock(bytes, mediaType),
            {
              type: "text",
              text: `Expense categories:\n${categoryLines(data.categories, ["expense"])}\n\nAccounts:\n${accountLines}`,
            },
          ],
        },
      ],
    });
    const resolved = resolveReceipt(out, data);
    if (!resolved.ok) throw new AiError("ai_failed");
    return resolved.proposal;
  });
  if (!result.ok) return fail(result.error);
  // A hint only: a failed lookup must not lose the reading the household already paid for.
  const possibleDuplicate = await findPossibleDuplicate(ctx, result.data).catch((error) => {
    console.error("[ai] duplicate lookup failed", error);
    return null;
  });
  return ok({ ...result.data, possibleDuplicate });
}

/** Import fallback: categories for lines the learned map, history and keywords could not place. */
export async function suggestCategoriesWithAi(input: unknown): Promise<ActionResult<Array<string | null>>> {
  const parsed = categorizeInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const access = await requireAi("categorize", "transactions.create");
  if (!access.ok) return access as Fail;
  const { ctx } = access;
  const result = await withAi(async () => {
    const data = await entryContext(ctx);
    const lines = parsed.data.lines;
    const out = await generate(ctx, categorizeModelSchema, {
      system: categorizePrompt(),
      maxTokens: 2048,
      messages: [
        {
          role: "user",
          content: `Categories:\n${categoryLines(data.categories, ["expense", "income"])}\n\nLines:\n${lines
            .map((l, i) => `${i + 1}. [${l.kind}] ${redactField(l.description, 100)}`)
            .join("\n")}`,
        },
      ],
    });
    const picks: Array<string | null> = lines.map(() => null);
    for (const p of out.picks) {
      const line = lines[p.line - 1];
      const category = p.category ? data.categories.get(p.category) : undefined;
      if (line && category && category.kind === line.kind) picks[p.line - 1] = category.id;
    }
    return picks;
  });
  return result.ok ? ok(result.data) : fail(result.error);
}

/** Throws when the text has a number that is not in the facts (the model must not compute). */
function assertNumbers(texts: string[], facts: string[]) {
  const bad = unverifiedNumbers(texts.join("\n"), facts);
  if (bad.length > 0) {
    console.warn("[ai] rejected output with unverified numbers", bad);
    throw new AiError("ai_failed");
  }
}

/** Short narrative for a month; the facts themselves are on the page already. */
export async function writeMonthlySummary(input: unknown): Promise<ActionResult<SummaryText>> {
  const parsed = summaryInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const access = await requireAi("summary");
  if (!access.ok) return access as Fail;
  const { ctx } = access;
  const locale = await getLocale();
  const today = todayIn(ctx.household.timezone);
  const month = `${parsed.data.month}-01`;
  if (!summaryMonths(today).includes(month)) return fail("invalid_input");
  const result = await withAi(async () => {
    const facts = await loadMonthFacts(ctx.user.claims, ctx.household.id, month, today);
    const money = (minor: number) => formatMoney(minor, ctx.household.currency, locale);
    const monthLabel = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
      dayToDate(month),
    );
    const json = JSON.stringify(factsForModel(facts, money, monthLabel), null, 1);
    const out = await generate(ctx, summaryModelSchema, {
      system: summaryPrompt(locale),
      maxTokens: 1500,
      messages: [{ role: "user", content: `Facts:\n${json}` }],
    });
    assertNumbers([out.headline, ...out.paragraphs], [json]);
    return out;
  });
  return result.ok ? ok(result.data) : fail(result.error);
}

/** Explains one anomaly the app found (recomputed here; the client only sends its key). */
export async function explainAnomaly(input: unknown): Promise<ActionResult<Explanation>> {
  const parsed = anomalyKeySchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const access = await requireAi("explain");
  if (!access.ok) return access as Fail;
  const { ctx } = access;
  const locale = await getLocale();
  const today = todayIn(ctx.household.timezone);
  const anomalies = await loadAnomalies(ctx.user.claims, ctx.household, today);
  const anomaly = anomalies.find((a) => a.key === parsed.data.key);
  if (!anomaly) return fail("not_found");
  const result = await withAi(async () => {
    const money = (minor: number) => formatMoney(minor, ctx.household.currency, locale);
    const json = JSON.stringify(explainAnomalyFacts(anomaly, money), null, 1);
    const out = await generate(ctx, explainModelSchema, {
      system: explainPrompt(locale),
      maxTokens: 1024,
      messages: [{ role: "user", content: `Finding:\n${json}` }],
    });
    assertNumbers([out.explanation, out.nextStep], [json]);
    return out;
  });
  return result.ok ? ok(result.data) : fail(result.error);
}

/** Explains a what-if result computed by `simulate` from the household's own averages. */
export async function explainSimulation(input: unknown): Promise<ActionResult<Explanation>> {
  const parsed = simulationInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const access = await requireAi("explain");
  if (!access.ok) return access as Fail;
  const { ctx } = access;
  const locale = await getLocale();
  const today = todayIn(ctx.household.timezone);
  const result = await withAi(async () => {
    const insights = await loadInsights(ctx.user.claims, ctx.household, today);
    const sim = simulate({
      today,
      extraMonthlyMinor: parsed.data.extraMonthlyMinor,
      monthlyIncomeMinor: insights.score.monthlyIncomeMinor,
      monthlyExpenseMinor: insights.score.monthlyExpenseMinor,
      liquidMinor: insights.liquidMinor,
      goals: insights.goals
        .filter((g) => g.status === "active")
        .map((g) => ({
          id: g.id,
          name: g.name,
          remainingMinor: g.targetMinor - g.savedMinor,
          suggestedMonthlyMinor: g.suggestedMonthlyMinor,
        })),
    });
    const money = (minor: number) => formatMoney(minor, ctx.household.currency, locale);
    const json = JSON.stringify(explainSimulationFacts(sim, money), null, 1);
    const out = await generate(ctx, explainModelSchema, {
      system: explainPrompt(locale),
      maxTokens: 1024,
      messages: [{ role: "user", content: `What-if result:\n${json}` }],
    });
    assertNumbers([out.explanation, out.nextStep], [json]);
    return out;
  });
  return result.ok ? ok(result.data) : fail(result.error);
}

const MAX_TOOL_ROUNDS = 5;

/**
 * Chat with your data. The model can only call the read-only tools in
 * `chat-tools.ts`; its final answer is checked so every number in it comes
 * from a tool result or the conversation.
 */
export async function askAssistant(input: unknown): Promise<ActionResult<{ answer: string }>> {
  const parsed = chatInputSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const access = await requireAi("chat");
  if (!access.ok) return access as Fail;
  const { ctx } = access;
  const locale = await getLocale();
  const today = todayIn(ctx.household.timezone);
  const toolCtx: ToolContext = {
    claims: ctx.user.claims,
    householdId: ctx.household.id,
    currency: ctx.household.currency,
    locale,
    today,
    userId: ctx.user.id,
  };
  const messages: Anthropic.MessageParam[] = parsed.data.messages.map((m) => ({
    role: m.role,
    content: m.role === "user" ? redact(m.text) : m.text,
  }));
  // Facts the answer may quote: the conversation, today's date and every tool result.
  const facts: string[] = [today, ...parsed.data.messages.map((m) => m.text)];
  const system = chatPrompt(locale, today, ctx.household.currency);

  const result = await withAi(async () => {
    let repaired = false;
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const response = await callModel(ctx, {
        system,
        messages,
        tools: round < MAX_TOOL_ROUNDS ? CHAT_TOOLS : undefined,
        maxTokens: 2048,
      });
      messages.push({ role: "assistant", content: response.content });
      const calls = response.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
      if (response.stop_reason === "tool_use" && calls.length > 0) {
        const results: Anthropic.ToolResultBlockParam[] = [];
        for (const call of calls) {
          try {
            const output = JSON.stringify(await runTool(call.name, call.input, toolCtx));
            facts.push(output);
            results.push({ type: "tool_result", tool_use_id: call.id, content: output });
          } catch (error) {
            if (!(error instanceof ToolInputError)) throw error;
            results.push({ type: "tool_result", tool_use_id: call.id, content: error.message, is_error: true });
          }
        }
        messages.push({ role: "user", content: results });
        continue;
      }
      const answer = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n")
        .trim();
      if (!answer) throw new AiError("ai_failed");
      const bad = unverifiedNumbers(answer, facts);
      if (bad.length === 0) return answer.slice(0, 2000);
      if (repaired) {
        console.warn("[ai] chat answer rejected, unverified numbers", bad);
        throw new AiError("ai_failed");
      }
      // One chance to fix it: point at the numbers that are not backed by a tool result.
      repaired = true;
      messages.push({
        role: "user",
        content: `These numbers in your answer are not in any tool result: ${bad.join(", ")}. Answer again using only numbers exactly as the tools returned them, or call a tool that returns them.`,
      });
    }
    throw new AiError("ai_failed");
  });
  return result.ok ? ok({ answer: result.data }) : fail(result.error);
}
