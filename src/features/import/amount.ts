/**
 * Parses an amount as banks write it: "1.234,56", "1,234.56", "-12,30",
 * "(12.30)", "R$ 12,30 D", "12.30-". Returns minor units (signed) or null.
 * `digits` is the currency's number of decimals.
 */
export function parseStatementAmount(raw: string, digits = 2): number | null {
  let s = raw.trim();
  if (s === "") return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  // Trailing debit/credit markers: "12,30 D", "12,30 C".
  const marker = /(\d)\s*([DC])$/i.exec(s);
  if (marker) {
    if (marker[2]!.toUpperCase() === "D") negative = !negative;
    s = s.slice(0, marker.index + 1);
  }
  if (s.endsWith("-")) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  s = s.replace(/[^\d,.\-+]/g, "");
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  } else if (s.startsWith("+")) s = s.slice(1);
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;

  const lastComma = s.lastIndexOf(",");
  const lastDot = s.lastIndexOf(".");
  let decimalSep: "," | "." | null = null;
  if (lastComma >= 0 && lastDot >= 0) decimalSep = lastComma > lastDot ? "," : ".";
  else if (lastComma >= 0) decimalSep = isThousands(s, ",", digits) ? null : ",";
  else if (lastDot >= 0) decimalSep = isThousands(s, ".", digits) ? null : ".";

  let intPart = s;
  let fracPart = "";
  if (decimalSep) {
    const at = s.lastIndexOf(decimalSep);
    intPart = s.slice(0, at);
    fracPart = s.slice(at + 1);
  }
  intPart = intPart.replace(/[.,]/g, "");
  if (fracPart.length > digits) {
    // More decimals than the currency has: round half away from zero.
    const extra = fracPart.slice(digits);
    fracPart = fracPart.slice(0, digits);
    const value = Number(intPart || "0") * 10 ** digits + Number(fracPart || "0") + (Number(extra[0]) >= 5 ? 1 : 0);
    return finite(negative ? -value : value);
  }
  const value = Number(intPart || "0") * 10 ** digits + Number(fracPart.padEnd(digits, "0") || "0");
  return finite(negative ? -value : value);
}

/** "1.234" or "1,234,567" (groups of exactly three after the first) read as thousands, not decimals. */
function isThousands(s: string, sep: string, digits: number): boolean {
  const parts = s.split(sep);
  if (parts.length > 2) return true;
  return digits !== 3 && parts[1]!.length === 3 && parts[0]!.length > 0 && parts[0] !== "0";
}

function finite(n: number): number | null {
  return Number.isSafeInteger(n) ? n : null;
}
