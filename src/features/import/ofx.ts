import { parseStatementAmount } from "./amount";
import { hashString } from "./decode";
import type { ImportRow } from "./types";

export type OfxStatement = { rows: ImportRow[]; currency: string | null; invalid: number };

function tag(block: string, name: string): string | null {
  // SGML (OFX 1.x) leaves leaf tags unclosed; XML (2.x) closes them.
  const match = new RegExp(`<${name}>([^<\\r\\n]*)`, "i").exec(block);
  return match ? decodeEntities(match[1]!.trim()) : null;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Reads bank or credit card transactions from an OFX file (1.x SGML or 2.x XML). */
export function parseOfx(text: string, digits = 2): OfxStatement {
  if (!/<OFX>/i.test(text)) throw new Error("not_ofx");
  const currency = tag(text, "CURDEF");
  const blocks = text.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi) ?? [];
  const rows: ImportRow[] = [];
  let invalid = 0;
  for (const block of blocks) {
    const posted = tag(block, "DTPOSTED") ?? "";
    const m = /^(\d{4})(\d{2})(\d{2})/.exec(posted);
    const amount = parseStatementAmount((tag(block, "TRNAMT") ?? "").replace(",", "."), digits);
    if (!m || amount === null || amount === 0) {
      invalid++;
      continue;
    }
    const date = `${m[1]}-${m[2]}-${m[3]}`;
    const name = tag(block, "NAME") ?? "";
    const memo = tag(block, "MEMO") ?? "";
    const description = (name && memo && !memo.includes(name) ? `${name} ${memo}` : memo || name)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200);
    const fitid = tag(block, "FITID");
    const externalId = fitid ? `ofx:${fitid.slice(0, 90)}` : `ofx:${hashString(`${date}|${amount}|${description}`)}`;
    rows.push({ date, amountMinor: amount, description, externalId });
  }
  return { rows, currency: currency ? currency.toUpperCase() : null, invalid };
}
