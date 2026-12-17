import { z } from "zod";
import { parseStatementAmount } from "@/features/import/amount";
import { normalizeText } from "@/features/import/merchant";
import { suggestCategory, type SuggestContext } from "@/features/import/suggest";
import { addDays, dayToDate, ISO_DAY } from "@/lib/dates";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

/**
 * Natural-language entry and receipt reading. The model only extracts text
 * spans and picks from lists we give it; amounts are parsed and dates are
 * computed here, so a hallucinated number can never become a transaction.
 */

export const MAX_ENTRY_TEXT = 200;

/** What the model returns for "gastei 45 no mercado ontem". Kept flat for structured outputs. */
export const entryModelSchema = z.object({
  understood: z.boolean().describe("false when the text does not describe a single expense or income"),
  action: z
    .enum(["add", "set", "increase"])
    .describe("add: a new entry; set: change the amount of an existing entry; increase: add to an existing entry"),
  type: z.enum(["expense", "income"]),
  amountText: z.string().describe("the amount exactly as the user wrote it, e.g. '45' or 'R$ 1.234,50'"),
  daysAgo: z.number().int().nullable().describe("0 today, 1 yesterday, 2 the day before; null if not said"),
  date: z.string().nullable().describe("YYYY-MM-DD only when the user gave an explicit calendar date"),
  merchant: z.string().describe("short description: merchant or what it was, max 60 characters"),
  category: z.string().nullable().describe("ref of the best category from the list, or null"),
  account: z.string().nullable().describe("ref of the account the user named, or null"),
});
export type EntryModelOutput = z.infer<typeof entryModelSchema>;

export const receiptModelSchema = z.object({
  isReceipt: z.boolean(),
  merchant: z.string().describe("store name as printed, max 60 characters"),
  totalText: z.string().describe("the total paid exactly as printed, e.g. '45,90'"),
  date: z.string().nullable().describe("purchase date as YYYY-MM-DD, or null if not printed"),
  items: z
    .array(z.object({ description: z.string(), amountText: z.string() }))
    .describe("line items as printed (at most 30); empty if unreadable"),
  category: z.string().nullable().describe("ref of the best expense category from the list, or null"),
  payment: z
    .enum(["credit", "debit", "pix", "cash", "other"])
    .nullable()
    .describe("how it was paid, only if printed (e.g. 'CARTAO DE CREDITO', 'PIX', 'DINHEIRO'); else null"),
  account: z.string().nullable().describe("ref of an account only if the receipt prints that bank or card name"),
});
export type ReceiptModelOutput = z.infer<typeof receiptModelSchema>;

export type CategoryOption = { id: string; name: string; kind: "expense" | "income"; parentName: string | null };
export type AccountOption = {
  id: string;
  name: string;
  type: "checking" | "savings" | "cash" | "investment" | "credit_card";
};

/** Short refs ("c1", "a2") instead of ids: fewer tokens and the model cannot invent a valid id. */
export function refList<T extends { id: string }>(items: T[], prefix: string) {
  const byRef = new Map(items.map((item, i) => [`${prefix}${i + 1}`, item]));
  return { byRef, refs: [...byRef.entries()].map(([ref, item]) => ({ ref, item })) };
}

export type CategorySource = "learned" | "history" | "keyword" | "ai";

export type EntryAction = "add" | "set" | "increase";

export type EntryProposal = {
  /** "set"/"increase" ask to change an existing entry named by `description` (ADR-058). */
  action: EntryAction;
  type: "expense" | "income";
  amountMinor: number;
  occurredOn: string;
  description: string;
  categoryId: string | null;
  categorySource: CategorySource | null;
  accountId: string | null;
};

export type ResolveContext = {
  today: string;
  digits: number;
  categories: Map<string, CategoryOption>;
  accounts: Map<string, AccountOption>;
  suggest: SuggestContext;
};

function cleanDescription(text: string): string {
  const t = text.replace(/\s+/g, " ").trim().slice(0, 60);
  return t ? t[0]!.toUpperCase() + t.slice(1) : "";
}

/** A date the model reported, accepted only when it is a real day within a sane range. */
export function resolveDate(today: string, date: string | null, daysAgo: number | null): string {
  const parsed = date !== null && ISO_DAY.test(date) ? dayToDate(date) : null;
  const real = parsed !== null && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  if (date && real) {
    if (date >= addDays(today, -400) && date <= addDays(today, 60)) return date;
  }
  if (daysAgo !== null && daysAgo >= 0 && daysAgo <= 60) return addDays(today, -daysAgo);
  return today;
}

/** True when `span` appears in `text`, ignoring case, accents and spacing. */
export function appearsIn(span: string, text: string): boolean {
  const s = normalizeText(span).replace(/\s/g, "");
  return s.length > 0 && normalizeText(text).replace(/\s/g, "").includes(s);
}

export function parsePositiveAmount(text: string, digits: number): number | null {
  const minor = parseStatementAmount(text, digits);
  if (minor === null) return null;
  const abs = Math.abs(minor);
  return abs > 0 && abs <= MAX_AMOUNT_MINOR ? abs : null;
}

/** Category: learned map, past entries and keywords first; the model's pick only as a fallback. */
export function resolveCategory(
  description: string,
  kind: "expense" | "income",
  modelRef: string | null,
  ctx: Pick<ResolveContext, "categories" | "suggest">,
): { categoryId: string | null; source: CategorySource | null } {
  const local = description ? suggestCategory(description, kind, ctx.suggest) : null;
  if (local) return { categoryId: local.categoryId, source: local.source };
  const picked = modelRef ? ctx.categories.get(modelRef) : undefined;
  if (picked && picked.kind === kind) return { categoryId: picked.id, source: "ai" };
  return { categoryId: null, source: null };
}

export function resolveEntry(
  text: string,
  out: EntryModelOutput,
  ctx: ResolveContext,
): { ok: true; proposal: EntryProposal } | { ok: false; reason: "not_understood" | "no_amount" } {
  if (!out.understood) return { ok: false, reason: "not_understood" };
  // The amount must be something the user actually typed.
  if (!appearsIn(out.amountText, text)) return { ok: false, reason: "no_amount" };
  const amountMinor = parsePositiveAmount(out.amountText, ctx.digits);
  if (amountMinor === null) return { ok: false, reason: "no_amount" };
  const description = cleanDescription(out.merchant);
  const category = resolveCategory(description, out.type, out.category, ctx);
  return {
    ok: true,
    proposal: {
      action: out.action,
      type: out.type,
      amountMinor,
      occurredOn: resolveDate(ctx.today, out.date, out.daysAgo),
      description,
      categoryId: category.categoryId,
      categorySource: category.source,
      accountId: (out.account && ctx.accounts.get(out.account)?.id) || null,
    },
  };
}

export type ReceiptPayment = "credit" | "debit" | "pix" | "cash" | "other";

export type ReceiptProposal = {
  totalMinor: number;
  occurredOn: string;
  description: string;
  categoryId: string | null;
  categorySource: CategorySource | null;
  items: Array<{ description: string; amountMinor: number }>;
  /** Sum of the items computed here; differs from the total when items were missed or misread. */
  itemsTotalMinor: number | null;
  /** How the receipt says it was paid, when printed. */
  payment: ReceiptPayment | null;
  /** The account the receipt points to (named on it, or the only account of the printed payment kind). */
  accountId: string | null;
  /** An existing expense with the same total a few days around the receipt date, if any. */
  possibleDuplicate: { description: string | null; occurredOn: string } | null;
};

const PAYMENT_ACCOUNT_TYPE: Partial<Record<ReceiptPayment, AccountOption["type"]>> = {
  credit: "credit_card",
  cash: "cash",
};

/**
 * The account for a receipt: the one the model saw printed on it, or else the
 * only account of the kind the payment method implies (credit → the single
 * credit card, cash → the single cash wallet). Never a guess between several.
 */
export function resolveReceiptAccount(
  payment: ReceiptPayment | null,
  modelRef: string | null,
  accounts: Map<string, AccountOption>,
): string | null {
  const named = modelRef ? accounts.get(modelRef) : undefined;
  const wanted = payment ? PAYMENT_ACCOUNT_TYPE[payment] : undefined;
  // A named account must not contradict the printed payment kind (a debit receipt naming the bank's credit card).
  if (named && (!wanted || named.type === wanted)) return named.id;
  if (!wanted) return null;
  const candidates = [...accounts.values()].filter((a) => a.type === wanted);
  return candidates.length === 1 ? candidates[0]!.id : null;
}

export function resolveReceipt(
  out: ReceiptModelOutput,
  ctx: ResolveContext,
): { ok: true; proposal: ReceiptProposal } | { ok: false; reason: "not_receipt" | "no_amount" } {
  if (!out.isReceipt) return { ok: false, reason: "not_receipt" };
  const totalMinor = parsePositiveAmount(out.totalText, ctx.digits);
  if (totalMinor === null) return { ok: false, reason: "no_amount" };
  const items = out.items
    .slice(0, 30)
    .map((i) => ({
      description: cleanDescription(i.description),
      amountMinor: parsePositiveAmount(i.amountText, ctx.digits),
    }))
    .filter((i): i is { description: string; amountMinor: number } => i.amountMinor !== null && i.description !== "");
  const description = cleanDescription(out.merchant);
  const category = resolveCategory(description, "expense", out.category, ctx);
  return {
    ok: true,
    proposal: {
      totalMinor,
      // A receipt date in the future or more than a year old is a misread: use today.
      occurredOn: resolveDate(ctx.today, out.date && out.date <= ctx.today ? out.date : null, null),
      description,
      categoryId: category.categoryId,
      categorySource: category.source,
      items,
      itemsTotalMinor: items.length ? items.reduce((s, i) => s + i.amountMinor, 0) : null,
      payment: out.payment,
      accountId: resolveReceiptAccount(out.payment, out.account, ctx.accounts),
      possibleDuplicate: null,
    },
  };
}

/** An existing entry that a "set"/"increase" command changes. */
export type EntryEdit = {
  transactionId: string;
  description: string;
  occurredOn: string;
  type: "expense" | "income";
  fromMinor: number;
  toMinor: number;
  /** The entry is an open running tab (ADR-057): the difference is noted as a purchase on `purchaseOn`. */
  tab: {
    purchaseOn: string;
    /**
     * The entry is not a tab yet: "padaria 30" found this month's "Padaria"
     * still unpaid. It only becomes a tab (what it was so far is its first
     * purchase) once the user says yes; otherwise nothing is noted.
     */
    convert?: boolean;
  } | null;
};

/** A proposal plus, for "editar padaria para 30", the entry it changes. */
export type EntryCommand = EntryProposal & { edit: EntryEdit | null };

export type EditCandidate = {
  id: string;
  type: string;
  description: string | null;
  amountMinor: number;
  occurredOn: string;
};

/**
 * The entry a voice edit refers to: the most recent one of the same type whose
 * description matches the spoken one (either contains the other, ignoring case
 * and accents). `rows` come newest first.
 */
export function pickEditTarget<T extends EditCandidate>(
  rows: T[],
  type: "expense" | "income",
  description: string,
): T | null {
  if (!description.trim()) return null;
  return (
    rows.find(
      (r) =>
        r.type === type &&
        r.description !== null &&
        (appearsIn(description, r.description) || appearsIn(r.description, description)),
    ) ?? null
  );
}

/** New amount of an edited entry, or null when it would be out of range. */
export function editedAmount(action: EntryAction, fromMinor: number, amountMinor: number): number | null {
  const to = action === "increase" ? fromMinor + amountMinor : amountMinor;
  return to > 0 && to <= MAX_AMOUNT_MINOR ? to : null;
}
