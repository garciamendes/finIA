/**
 * CSV writing for exports. Text cells that a spreadsheet would run as a
 * formula (= + - @, tab, CR) get a leading apostrophe (CSV injection).
 */
/** `{ raw }` marks a value we produced (a number as text) that must not be guarded. */
export type CsvCell = string | number | null | undefined | { raw: string };

export function csvCell(value: CsvCell, delimiter: string): string {
  if (value === null || value === undefined) return "";
  let s = typeof value === "object" ? value.raw : String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (s.includes('"') || s.includes(delimiter) || /[\r\n]/.test(s) || s !== s.trim()) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** Rows to CSV text with CRLF line ends and a UTF-8 BOM so Excel reads accents correctly. */
export function toCsv(header: string[], rows: CsvCell[][], delimiter: string): string {
  const lines = [header.map((h) => csvCell(h, delimiter)).join(delimiter)];
  for (const row of rows) lines.push(row.map((c) => csvCell(c, delimiter)).join(delimiter));
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** Minor units as a plain decimal ("-1234.50"), with the locale's decimal separator. */
export function decimalAmount(minor: number, digits: number, decimalSeparator: "." | ","): { raw: string } {
  const negative = minor < 0;
  const abs = Math.abs(minor);
  const s =
    digits === 0
      ? String(abs)
      : `${Math.floor(abs / 10 ** digits)}${decimalSeparator}${String(abs % 10 ** digits).padStart(digits, "0")}`;
  return { raw: negative ? `-${s}` : s };
}

/** Spreadsheet conventions: Portuguese Excel expects ";" and a decimal comma. */
export function csvConventions(locale: string): { delimiter: string; decimal: "." | "," } {
  return locale === "pt-BR" ? { delimiter: ";", decimal: "," } : { delimiter: ",", decimal: "." };
}
