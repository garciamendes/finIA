/**
 * Money is stored and computed as integer minor units (e.g. cents) and only
 * formatted at the edges. Never use floats for amounts.
 */

/** Largest amount accepted anywhere (matches the DB check). */
export const MAX_AMOUNT_MINOR = 99_999_999_999_99;

const digitsCache = new Map<string, number>();

/** Number of minor-unit digits for an ISO 4217 currency (BRL 2, JPY 0, ...). */
export function currencyDigits(currency: string): number {
  let digits = digitsCache.get(currency);
  if (digits === undefined) {
    digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
    digitsCache.set(currency, digits);
  }
  return digits;
}

export function formatMoney(
  minor: number,
  currency: string,
  locale: string,
  options: { signDisplay?: Intl.NumberFormatOptions["signDisplay"] } = {},
): string {
  const digits = currencyDigits(currency);
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: options.signDisplay ?? "auto",
  }).format(minor / 10 ** digits);
}

/**
 * Keypad entry: digits are typed from the right like a cash register
 * ("1", "12", "123" = 0.01, 0.12, 1.23 for 2-digit currencies).
 */
export function keypadToMinor(digits: string): number {
  const clean = digits.replace(/\D/g, "").replace(/^0+/, "").slice(0, 15);
  if (!clean) return 0;
  return Math.min(Number(clean), MAX_AMOUNT_MINOR);
}

export function pressKeypad(current: string, key: string): string {
  if (key === "backspace") return current.slice(0, -1);
  if (key === "clear") return "";
  if (!/^\d{1,2}$/.test(key)) return current;
  const next = (current + key).replace(/^0+/, "");
  return keypadToMinor(next) >= MAX_AMOUNT_MINOR ? current : next;
}

/**
 * Parses a typed amount like "1.234,56", "1,234.56", "1234.5" or "12" into
 * minor units. The last "," or "." followed by at most `digits` digits is the
 * decimal separator; other separators are grouping. Returns null if invalid.
 */
export function parseAmount(input: string, currency: string): number | null {
  const digits = currencyDigits(currency);
  const text = input
    .trim()
    .replace(/[\s ]/g, "")
    .replace(/[^\d.,-]/g, "");
  if (!text || text.includes("-")) return null;
  const lastSep = Math.max(text.lastIndexOf(","), text.lastIndexOf("."));
  let integer = text;
  let fraction = "";
  if (lastSep >= 0) {
    const tail = text.slice(lastSep + 1);
    // "1.234" (3 digits after the separator) is grouping for 2-digit currencies.
    const isDecimal = digits > 0 && tail.length <= digits;
    if (isDecimal) {
      integer = text.slice(0, lastSep);
      fraction = tail;
    }
  }
  integer = integer.replace(/[.,]/g, "");
  if (!/^\d*$/.test(integer) || !/^\d*$/.test(fraction) || (integer === "" && fraction === "")) return null;
  const minor = Number(integer || "0") * 10 ** digits + Number(fraction.padEnd(digits, "0") || "0");
  if (!Number.isSafeInteger(minor) || minor > MAX_AMOUNT_MINOR) return null;
  return minor;
}

/** Minor units as a plain decimal string for inputs ("1234.5" style, locale-free). */
export function minorToInput(minor: number, currency: string, locale: string): string {
  const digits = currencyDigits(currency);
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    useGrouping: false,
  }).format(minor / 10 ** digits);
}
