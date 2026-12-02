import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { JwtClaims } from "@/db/client";
import { listAccounts } from "@/features/accounts/queries";
import { monthBudgets } from "@/features/budgets/queries";
import { listCategories } from "@/features/categories/queries";
import { listGoals } from "@/features/goals/queries";
import { normalizeText } from "@/features/import/merchant";
import { listTransactions } from "@/features/transactions/queries";
import { redactField } from "@/lib/ai/redact";
import { addMonths, ISO_DAY, ISO_MONTH } from "@/lib/dates";
import { currencyDigits, formatMoney } from "@/lib/money";
import { parsePositiveAmount } from "./entry";
import { monthTotals } from "./data";

/**
 * The only things the chat model can do: a fixed set of typed, read-only
 * tools. Inputs are validated with Zod, every query runs under the user's RLS
 * (private entries of other members stay hidden; aggregates include them only
 * as totals, as everywhere else in the app) and amounts are formatted here.
 * There is no free-form SQL and no write tool.
 */

export type ToolContext = {
  claims: JwtClaims;
  householdId: string;
  currency: string;
  locale: string;
  today: string;
  userId: string;
};

const month = z.string().regex(ISO_MONTH);
const day = z.string().regex(ISO_DAY);

export const toolInputSchemas = {
  spending_by_category: z.object({ month }).strict(),
  monthly_totals: z.object({ from_month: month, to_month: month }).strict(),
  search_transactions: z
    .object({
      text: z.string().max(100).nullable().optional(),
      type: z.enum(["expense", "income", "transfer"]).nullable().optional(),
      category: z.string().max(60).nullable().optional(),
      from_date: day.nullable().optional(),
      to_date: day.nullable().optional(),
      min_amount: z.string().max(20).nullable().optional(),
      max_amount: z.string().max(20).nullable().optional(),
    })
    .strict(),
  budget_status: z.object({ month }).strict(),
  goals_status: z.object({}).strict(),
  account_balances: z.object({}).strict(),
} as const;

export type ToolName = keyof typeof toolInputSchemas;

const monthProp = { type: "string", description: "Month as YYYY-MM" } as const;
const nullableString = (description: string) => ({ anyOf: [{ type: "string" }, { type: "null" }], description });

/** Definitions sent to the model (JSON Schema mirrors the Zod schemas above). */
export const CHAT_TOOLS: Anthropic.Tool[] = [
  {
    name: "spending_by_category",
    description:
      "Spending per top-level expense category in one month, largest first, with the month's total. Includes every member's entries as totals.",
    input_schema: {
      type: "object",
      properties: { month: monthProp },
      required: ["month"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "monthly_totals",
    description: "Income, spending and balance (income minus spending) per month for a range of up to 12 months.",
    input_schema: {
      type: "object",
      properties: { from_month: monthProp, to_month: monthProp },
      required: ["from_month", "to_month"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "search_transactions",
    description:
      "Find individual entries the user can see (newest first). Returns up to 20 entries plus the count and the spending and income totals of up to 200 matches. Use null for filters you do not need.",
    input_schema: {
      type: "object",
      properties: {
        text: nullableString("Words in the description, e.g. a merchant name"),
        type: { anyOf: [{ type: "string", enum: ["expense", "income", "transfer"] }, { type: "null" }] },
        category: nullableString("Category name as the user calls it"),
        from_date: nullableString("YYYY-MM-DD"),
        to_date: nullableString("YYYY-MM-DD"),
        min_amount: nullableString("Minimum amount, e.g. '100' or '99,90'"),
        max_amount: nullableString("Maximum amount"),
      },
      required: ["text", "type", "category", "from_date", "to_date", "min_amount", "max_amount"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "budget_status",
    description: "Budget and spending per top-level expense category for one month, with what is left or over.",
    input_schema: {
      type: "object",
      properties: { month: monthProp },
      required: ["month"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "goals_status",
    description: "Savings goals: target, saved so far, progress, target date and suggested monthly amount.",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
  {
    name: "account_balances",
    description: "Current balance of each active account the user can see, and the total.",
    input_schema: { type: "object", properties: {}, required: [], additionalProperties: false },
    strict: true,
  },
];

const SEARCH_SHOWN = 20;
const SEARCH_SCAN = 200;

function monthStartOf(m: string) {
  return `${m}-01`;
}

/** Runs one tool. Returns JSON-serializable data; throws ToolInputError on bad input. */
export class ToolInputError extends Error {}

export async function runTool(name: string, rawInput: unknown, ctx: ToolContext): Promise<unknown> {
  if (!(name in toolInputSchemas)) throw new ToolInputError(`unknown tool ${name}`);
  const parsed = toolInputSchemas[name as ToolName].safeParse(rawInput);
  if (!parsed.success) throw new ToolInputError(`invalid input for ${name}`);
  const money = (minor: number) => formatMoney(minor, ctx.currency, ctx.locale);
  const input = parsed.data as Record<string, string | null | undefined>;

  switch (name as ToolName) {
    case "spending_by_category": {
      const lines = await monthBudgets(ctx.claims, ctx.householdId, monthStartOf(input.month!));
      const spent = lines.filter((l) => l.spentMinor > 0).sort((a, b) => b.spentMinor - a.spentMinor);
      return {
        month: input.month,
        total: money(spent.reduce((s, l) => s + l.spentMinor, 0)),
        categories: spent.map((l) => ({ category: l.name, spent: money(l.spentMinor) })),
      };
    }
    case "monthly_totals": {
      let from = monthStartOf(input.from_month!);
      const to = monthStartOf(input.to_month!);
      if (from > to) throw new ToolInputError("from_month is after to_month");
      if (addMonths(from, 11) < to) from = addMonths(to, -11);
      const rows = await monthTotals(ctx.claims, ctx.householdId, from, to);
      return rows.map((r) => ({
        month: r.month.slice(0, 7),
        income: money(r.incomeMinor),
        spending: money(r.expenseMinor),
        balance: money(r.incomeMinor - r.expenseMinor),
      }));
    }
    case "search_transactions": {
      const digits = currencyDigits(ctx.currency);
      let categoryId: string | undefined;
      if (input.category) {
        const wanted = normalizeText(input.category);
        const cats = await listCategories(ctx.claims, ctx.householdId);
        const match =
          cats.find((c) => normalizeText(c.name) === wanted) ??
          cats.find((c) => normalizeText(c.name).includes(wanted) || wanted.includes(normalizeText(c.name)));
        if (!match) return { error: "no category with that name", matches: 0 };
        categoryId = match.id;
      }
      const page = await listTransactions(
        ctx.claims,
        ctx.householdId,
        {
          q: input.text ?? undefined,
          type: (input.type as "expense" | "income" | "transfer" | null) ?? undefined,
          categoryId,
          from: input.from_date ?? undefined,
          to: input.to_date ?? undefined,
          min: input.min_amount ? (parsePositiveAmount(input.min_amount, digits) ?? undefined) : undefined,
          max: input.max_amount ? (parsePositiveAmount(input.max_amount, digits) ?? undefined) : undefined,
        },
        null,
        SEARCH_SCAN,
      );
      const items = page.items;
      return {
        matches: items.length,
        moreThanCounted: page.nextCursor !== null,
        totalSpending: money(items.filter((t) => t.type === "expense").reduce((s, t) => s + t.amountMinor, 0)),
        totalIncome: money(items.filter((t) => t.type === "income").reduce((s, t) => s + t.amountMinor, 0)),
        entries: items.slice(0, SEARCH_SHOWN).map((t) => ({
          date: t.occurredOn,
          type: t.type,
          description: redactField(t.description, 80) || null,
          category: t.category?.name ?? null,
          account: t.account.name,
          amount: money(t.amountMinor),
          byMe: t.createdBy.id === ctx.userId,
        })),
      };
    }
    case "budget_status": {
      const lines = await monthBudgets(ctx.claims, ctx.householdId, monthStartOf(input.month!));
      return lines
        .filter((l) => l.budgetMinor !== null || l.spentMinor > 0)
        .map((l) => ({
          category: l.name,
          budget: l.budgetMinor === null ? null : money(l.budgetMinor),
          spent: money(l.spentMinor),
          left: l.budgetMinor === null ? null : money(Math.max(0, l.budgetMinor - l.spentMinor)),
          over: l.budgetMinor !== null && l.spentMinor > l.budgetMinor ? money(l.spentMinor - l.budgetMinor) : null,
          percentUsed: l.budgetMinor === null ? null : `${l.percent}%`,
        }));
    }
    case "goals_status": {
      const goals = await listGoals(ctx.claims, ctx.householdId, ctx.today);
      return goals
        .filter((g) => !g.archived)
        .map((g) => ({
          goal: g.name,
          status: g.status,
          target: money(g.targetMinor),
          saved: money(g.savedMinor),
          remaining: money(Math.max(0, g.targetMinor - g.savedMinor)),
          progress: `${g.progress}%`,
          targetDate: g.targetDate,
          suggestedMonthly: g.suggestedMonthlyMinor === null ? null : money(g.suggestedMonthlyMinor),
        }));
    }
    case "account_balances": {
      const accounts = (await listAccounts(ctx.claims, ctx.householdId)).filter((a) => !a.archived);
      return {
        total: money(accounts.reduce((s, a) => s + a.balanceMinor, 0)),
        accounts: accounts.map((a) => ({ account: a.name, type: a.type, balance: money(a.balanceMinor) })),
      };
    }
  }
}
