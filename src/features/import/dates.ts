export type DateFormat = "ymd" | "dmy" | "mdy";

const PATTERN = /^(\d{1,4})[/\-.](\d{1,2})[/\-.](\d{1,4})/;

/** Reads a statement date as YYYY-MM-DD, or null. Two-digit years are 20xx. */
export function parseStatementDate(raw: string, format: DateFormat): string | null {
  const s = raw.trim();
  const compact = /^(\d{4})(\d{2})(\d{2})/.exec(s);
  let y: number, m: number, d: number;
  if (compact && format === "ymd") {
    [y, m, d] = [Number(compact[1]), Number(compact[2]), Number(compact[3])];
  } else {
    const match = PATTERN.exec(s);
    if (!match) return null;
    const [a, b, c] = [match[1]!, match[2]!, match[3]!];
    if (format === "ymd") [y, m, d] = [Number(a), Number(b), Number(c)];
    else if (format === "dmy") [d, m, y] = [Number(a), Number(b), Number(c)];
    else [m, d, y] = [Number(a), Number(b), Number(c)];
    if (format !== "ymd" && c.length === 2) y += 2000;
    if (format === "ymd" && a.length !== 4) return null;
  }
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1) return null;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d > days) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Guesses the format from sample values: the one that parses every sample,
 * preferring day-first (the Brazilian default) when both fit.
 */
export function detectDateFormat(samples: string[]): DateFormat | null {
  const values = samples.map((s) => s.trim()).filter(Boolean);
  if (values.length === 0) return null;
  const order: DateFormat[] = ["ymd", "dmy", "mdy"];
  for (const f of order) {
    if (values.every((v) => parseStatementDate(v, f) !== null)) return f;
  }
  return null;
}
