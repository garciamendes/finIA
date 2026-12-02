/** Lowercase, no accents, single spaces. */
export function normalizeText(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

// Words banks put in front of the merchant name.
const NOISE = new Set([
  "compra",
  "compras",
  "cartao",
  "credito",
  "debito",
  "pagamento",
  "pag",
  "pgto",
  "pix",
  "enviado",
  "recebido",
  "transferencia",
  "ted",
  "doc",
  "boleto",
  "deb",
  "aut",
  "automatico",
  "elo",
  "visa",
  "master",
  "mastercard",
  "nacional",
  "internacional",
  "estabelecimento",
  "no",
  "na",
  "em",
  "de",
  "do",
  "da",
  "purchase",
  "card",
  "pos",
  "payment",
  "debit",
  "credit",
  "parcela",
]);

/**
 * Reduces a statement description to a stable merchant key, e.g.
 * "COMPRA CARTAO DEB 12/03 IFOOD*RESTAURANTE SP" → "ifood restaurante".
 * Dates, numbers, card fragments, city/state suffixes and bank prefixes are dropped.
 */
export function merchantKey(description: string): string {
  const words = normalizeText(description)
    .replace(/[*_#/\\|.,;:()[\]{}'"!?+-]/g, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !/\d/.test(w) && !NOISE.has(w));
  // Trailing two-letter state codes (SP, RJ...) and "br".
  while (words.length > 1 && words[words.length - 1]!.length === 2) words.pop();
  return words.slice(0, 3).join(" ").slice(0, 80);
}
