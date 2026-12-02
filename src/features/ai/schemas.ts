import { z } from "zod";
import { ISO_MONTH } from "@/lib/dates";
import { MAX_AMOUNT_MINOR } from "@/lib/money";
import { MAX_ENTRY_TEXT } from "./entry";

/** Action inputs. */
export const entryTextSchema = z.object({ text: z.string().trim().min(2).max(MAX_ENTRY_TEXT) });
export const summaryInputSchema = z.object({ month: z.string().regex(ISO_MONTH) });
export const anomalyKeySchema = z.object({ key: z.string().min(1).max(200) });
export const simulationInputSchema = z.object({ extraMonthlyMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR) });
export const aiSwitchSchema = z.object({ enabled: z.boolean() });

export const MAX_CHAT_TURNS = 12;
export const MAX_CHAT_TEXT = 500;
export const chatInputSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), text: z.string().trim().min(1).max(2000) }))
    .min(1)
    .max(MAX_CHAT_TURNS)
    .refine((m) => m[m.length - 1]!.role === "user" && m[m.length - 1]!.text.length <= MAX_CHAT_TEXT, "last"),
});
export type ChatTurn = z.infer<typeof chatInputSchema>["messages"][number];

export const MAX_CATEGORIZE_LINES = 50;
export const categorizeInputSchema = z.object({
  lines: z
    .array(z.object({ description: z.string().trim().min(1).max(200), kind: z.enum(["expense", "income"]) }))
    .min(1)
    .max(MAX_CATEGORIZE_LINES),
});

/** Model outputs (kept flat; lengths are checked again after parsing). */
export const summaryModelSchema = z.object({
  headline: z.string().min(1).max(140),
  paragraphs: z.array(z.string().min(1).max(500)).min(1).max(3),
});
export type SummaryText = z.infer<typeof summaryModelSchema>;

export const explainModelSchema = z.object({
  explanation: z.string().min(1).max(500),
  nextStep: z.string().min(1).max(240),
});
export type Explanation = z.infer<typeof explainModelSchema>;

export const categorizeModelSchema = z.object({
  picks: z.array(z.object({ line: z.number().int(), category: z.string().nullable() })),
});
