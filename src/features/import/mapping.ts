import { parseStatementAmount } from "./amount";
import { detectDateFormat, parseStatementDate, type DateFormat } from "./dates";
import { hashString } from "./decode";
import { normalizeText } from "./merchant";
import type { ImportRow } from "./types";

/** Which CSV columns hold what (0-based indexes). */
export type CsvMapping = {
  hasHeader: boolean;
  date: number;
  dateFormat: DateFormat;
  description: number;
  /** One signed amount column, or separate debit/credit columns. */
  amount: { kind: "single"; column: number } | { kind: "split"; debit: number; credit: number };
  /** Flip signs (card statements that list purchases as positive). */
  invert: boolean;
};

const HEADER_HINTS = {
  date: ["data", "date", "fecha", "dt", "lancamento", "data lancamento", "posted"],
  description: [
    "descricao",
    "description",
    "historico",
    "memo",
    "estabelecimento",
    "detalhes",
    "title",
    "titulo",
    "payee",
    "lancamento",
  ],
  amount: ["valor", "amount", "value", "quantia", "montante", "valor (r$)"],
  debit: ["debito", "debit", "saida", "saidas", "withdrawal"],
  credit: ["credito", "credit", "entrada", "entradas", "deposit"],
};

function findColumn(header: string[], hints: string[], used: Set<number>): number {
  const norm = header.map((h) => normalizeText(h));
  for (const hint of hints) {
    const i = norm.findIndex((h, idx) => !used.has(idx) && h === hint);
    if (i >= 0) return i;
  }
  for (const hint of hints) {
    const i = norm.findIndex((h, idx) => !used.has(idx) && h.includes(hint));
    if (i >= 0) return i;
  }
  return -1;
}

/** Best guess from the header names, or from the shape of the values when there is no header. */
export function guessMapping(rows: string[][]): CsvMapping | null {
  if (rows.length === 0) return null;
  const width = Math.max(...rows.slice(0, 20).map((r) => r.length));
  const first = rows[0]!;
  const hasHeader =
    first.every((c) => parseStatementAmount(c) === null || c.trim() === "") && first.some((c) => /[a-z]/i.test(c));
  const body = hasHeader ? rows.slice(1) : rows;
  const sample = body.slice(0, 30);
  const used = new Set<number>();

  let date = hasHeader ? findColumn(first, HEADER_HINTS.date, used) : -1;
  if (date < 0) {
    date = [...Array(width).keys()].find((i) => detectDateFormat(sample.map((r) => r[i] ?? "")) !== null) ?? -1;
  }
  if (date < 0) return null;
  used.add(date);
  const dateFormat = detectDateFormat(sample.map((r) => r[date] ?? "")) ?? "dmy";

  let amount: CsvMapping["amount"] | null = null;
  if (hasHeader) {
    const single = findColumn(first, HEADER_HINTS.amount, used);
    if (single >= 0) amount = { kind: "single", column: single };
    else {
      const debit = findColumn(first, HEADER_HINTS.debit, used);
      const credit = findColumn(first, HEADER_HINTS.credit, used);
      if (debit >= 0 && credit >= 0) amount = { kind: "split", debit, credit };
    }
  }
  if (!amount) {
    // Rightmost column whose values all parse as amounts (balances are often last; prefer the first match from the left after the date).
    const candidates = [...Array(width).keys()].filter(
      (i) => !used.has(i) && sample.length > 0 && sample.every((r) => parseStatementAmount(r[i] ?? "") !== null),
    );
    if (candidates.length === 0) return null;
    amount = { kind: "single", column: candidates[0]! };
  }
  if (amount.kind === "single") used.add(amount.column);
  else used.add(amount.debit).add(amount.credit);

  let description = hasHeader ? findColumn(first, HEADER_HINTS.description, used) : -1;
  if (description < 0) {
    // The widest text column.
    let best = -1;
    let bestLen = -1;
    for (let i = 0; i < width; i++) {
      if (used.has(i)) continue;
      const len = sample.reduce((s, r) => s + (r[i]?.length ?? 0), 0);
      if (len > bestLen) {
        bestLen = len;
        best = i;
      }
    }
    description = best;
  }
  return { hasHeader, date, dateFormat, description, amount, invert: false };
}

export type MappedCsv = { rows: ImportRow[]; invalidLines: number[] };

/** Applies a mapping. Lines whose date or amount cannot be read are reported by number (1-based). */
export function applyMapping(rows: string[][], mapping: CsvMapping, digits = 2): MappedCsv {
  const out: ImportRow[] = [];
  const invalidLines: number[] = [];
  const seen = new Map<string, number>();
  rows.forEach((cells, index) => {
    if (mapping.hasHeader && index === 0) return;
    const date = parseStatementDate(cells[mapping.date] ?? "", mapping.dateFormat);
    let amount: number | null;
    if (mapping.amount.kind === "single") amount = parseStatementAmount(cells[mapping.amount.column] ?? "", digits);
    else {
      const debit = parseStatementAmount(cells[mapping.amount.debit] ?? "", digits);
      const credit = parseStatementAmount(cells[mapping.amount.credit] ?? "", digits);
      amount = debit === null && credit === null ? null : (credit ?? 0) - Math.abs(debit ?? 0);
    }
    if (!date || amount === null || amount === 0) {
      invalidLines.push(index + 1);
      return;
    }
    if (mapping.invert) amount = -amount;
    const description = (mapping.description >= 0 ? (cells[mapping.description] ?? "") : "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200);
    // Identical lines in one file are kept apart by their occurrence number.
    const base = `${date}|${amount}|${normalizeText(description)}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.push({ date, amountMinor: amount, description, externalId: `csv:${hashString(`${base}|${n}`)}` });
  });
  return { rows: out, invalidLines };
}
