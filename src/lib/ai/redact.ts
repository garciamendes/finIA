/**
 * Removes personal identifiers from free text before it goes to the model:
 * e-mails, URLs, CPF/CNPJ, card and account numbers, phone numbers and Pix
 * random keys. Amounts ("45", "1.234,56") and short numbers stay readable.
 */
const PATTERNS: Array<[RegExp, string]> = [
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]"],
  [/\bhttps?:\/\/\S+/gi, "[link]"],
  // Pix random key (UUID).
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[id]"],
  // CNPJ 00.000.000/0000-00 and CPF 000.000.000-00 (formatted).
  [/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, "[doc]"],
  [/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, "[doc]"],
  // Card numbers: 13–19 digits, optionally grouped by spaces or dashes.
  [/\b(?:\d[ -]?){12,18}\d\b/g, "[number]"],
  // Phone numbers: +55 (11) 91234-5678, (11) 1234-5678, 11 91234 5678…
  [/(?:\+\d{1,3}[\s-]?)?\(?\b\d{2}\)?[\s-]?9?\d{4}[\s-]\d{4}\b/g, "[phone]"],
  // Any other long run of digits (CPF unformatted, account numbers, barcodes).
  [/\b\d{9,}\b/g, "[number]"],
];

export function redact(text: string): string {
  let out = text;
  for (const [pattern, label] of PATTERNS) out = out.replace(pattern, label);
  return out;
}

/** Redacts and trims to `max` characters (the model never needs more for one field). */
export function redactField(text: string | null | undefined, max = 120): string {
  if (!text) return "";
  return redact(text).replace(/\s+/g, " ").trim().slice(0, max);
}
