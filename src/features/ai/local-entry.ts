import { normalizeText } from "@/features/import/merchant";
import type { EntryModelOutput } from "./entry";
import { spokenNumbersToDigits } from "./spoken-numbers";

/**
 * Reads short spoken or typed notes without the model ("padaria 30",
 * "gastei 45 no mercado ontem", "editar padaria para 30", "soma 5 na padaria",
 * "recebi 200 de freela"). Used when AI is off, not configured, over its cap or
 * failing, so voice commands keep working (ADR-058). The output goes through
 * the same `resolveEntry` checks as the model's.
 */

const AMOUNT =
  /(?:r\$|us\$|\$)?\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:[.,]\d{1,2})?)(\s*(?:reais|real|conto|contos|dolares|dollars|bucks))?/gi;

const SET =
  /\b(editar|edita|edite|mudar|muda|mude|alterar|altera|altere|corrigir|corrige|atualizar|atualiza|ajustar|ajusta|change|update|set|fix|correct)\b/;
const INCREASE = /\b(soma|somar|some|acrescenta|acrescentar|acrescente|mais|plus)\b|\badd\b.*\bto\b/;
const INCOME =
  /\b(recebi|receber|recebido|recebimento|ganhei|salario|renda|entrada|received|receive|earned|salary|income|got paid)\b/;

// Words that carry no description: verbs, articles, prepositions, money words.
const FILLER = new Set(
  (
    "adicionar adiciona adicione lancar lanca lance lancei anotar anota anote anotei registrar registra registre " +
    "gastei gasto gastos gastar paguei pagar pago comprei compra despesa recebi receber recebido ganhei entrada " +
    "editar edita edite mudar muda mude alterar altera altere corrigir corrige atualizar atualiza ajustar ajusta " +
    "soma somar some acrescenta acrescentar acrescente mais valor total conta reais real conto contos " +
    "o a os as um uma de do da dos das no na nos nas em com por pelo pela para pra pro ao e que " +
    "hoje ontem anteontem " +
    "add log spent spend paid pay bought buy received receive earned got change update set fix correct plus " +
    "the an of at on in for to from with and my bucks dollars today yesterday tab"
  ).split(" "),
);

function pickAmount(text: string): { span: string; index: number } | null {
  const matches = [...text.matchAll(AMOUNT)];
  if (matches.length === 0) return null;
  // Prefer an amount written as money ("R$ 30", "30 reais"); otherwise the last number.
  const money = matches.find((m) => /^\s*(r\$|us\$|\$)/i.test(m[0]) || m[2]);
  const chosen = money ?? matches[matches.length - 1]!;
  const span = chosen[1]!;
  return { span, index: chosen.index! + chosen[0].indexOf(span) };
}

export function parseEntryLocally(note: string): EntryModelOutput {
  // Dictation may spell the amount out ("padaria trinta"): read it as digits.
  const text = spokenNumbersToDigits(note);
  const folded = normalizeText(text);
  const amount = pickAmount(text);
  const action = SET.test(folded) ? "set" : INCREASE.test(folded) ? "increase" : "add";
  const type = INCOME.test(folded) ? "income" : "expense";
  const daysAgo = /\banteontem\b|day before yesterday/.test(folded)
    ? 2
    : /\bontem\b|\byesterday\b/.test(folded)
      ? 1
      : /\bhoje\b|\btoday\b/.test(folded)
        ? 0
        : null;
  const rest = amount ? text.slice(0, amount.index) + " " + text.slice(amount.index + amount.span.length) : text;
  const merchant = normalizeText(rest)
    .replace(/r\$|us\$|\$/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !FILLER.has(w) && !/^\d+$/.test(w))
    .join(" ")
    .slice(0, 60);
  // Keep the user's own accents: take the words back from the original text when they appear there.
  const original = text
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => merchant.split(" ").includes(normalizeText(w)))
    .join(" ");
  return {
    understood: amount !== null,
    action,
    type,
    amountText: amount?.span ?? "",
    daysAgo,
    date: null,
    merchant: (original || merchant).slice(0, 60),
    category: null,
    account: null,
  };
}
