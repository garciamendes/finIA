import { createHash } from "node:crypto";
import { todayIn } from "@/lib/dates";
import type { ImportRow } from "@/features/import/types";

/** A bank account or card at the provider, as shown when linking. */
export type BankAccount = {
  id: string;
  itemId: string;
  name: string;
  number: string | null;
  kind: "bank" | "card";
  currency: string | null;
  /** What the bank reports now, as provider numbers (see `bankBalance`). */
  balance: ProviderBalance;
};

/** The balance fields of a provider account. */
export type ProviderBalance = {
  balance?: number | null;
  creditLimit?: number | null;
  availableCreditLimit?: number | null;
};

/** The fields we read from a Pluggy transaction. */
export type BankTransaction = {
  id: string;
  description?: string | null;
  descriptionRaw?: string | null;
  amount: number;
  amountInAccountCurrency?: number | null;
  date: string;
  type?: "DEBIT" | "CREDIT" | string | null;
  status?: "POSTED" | "PENDING" | string | null;
  providerId?: string | null;
  creditCardMetadata?: { installmentNumber?: number | null; totalInstallments?: number | null } | null;
};

/** Days fetched on the first sync of an account. */
export const FIRST_SYNC_DAYS = 60;
/** Days re-read before the last sync, for lines the bank posts late. */
export const SYNC_OVERLAP_DAYS = 7;

/**
 * The day a line happened, in the household's time zone. Banks often send
 * dates as midnight UTC, which are calendar days, not instants.
 */
export function bankDay(iso: string, timeZone: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  if (/^\d{4}-\d{2}-\d{2}T00:00:00(\.0+)?Z$/.test(iso)) return iso.slice(0, 10);
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : todayIn(timeZone, d);
}

/** Stable id of a bank line: the bank's own id when Open Finance gives one. */
export function bankExternalId(t: Pick<BankTransaction, "id" | "providerId">): string {
  const raw = t.providerId ? `of:${t.providerId}` : `pluggy:${t.id}`;
  return raw.length <= 100 ? raw : `of#${createHash("sha256").update(raw).digest("hex").slice(0, 40)}`;
}

/**
 * Turns provider lines into import rows: money out is negative (by the line's
 * DEBIT/CREDIT type, so card purchases come out as expenses whatever sign the
 * bank uses), pending lines wait until they are posted, and installments say
 * which one they are.
 */
export function toImportRows(
  lines: BankTransaction[],
  opts: { timeZone: string; digits: number; today: string },
): { rows: ImportRow[]; invalid: number } {
  const rows: ImportRow[] = [];
  let invalid = 0;
  const seen = new Set<string>();
  for (const t of lines) {
    if (t.status === "PENDING") continue;
    const value = t.amountInAccountCurrency ?? t.amount;
    const date = bankDay(t.date, opts.timeZone);
    if (!Number.isFinite(value) || value === 0 || !date) {
      invalid++;
      continue;
    }
    // Future installments arrive through the card's own installment plan.
    if (date > opts.today) continue;
    const minor = Math.round(Math.abs(value) * 10 ** opts.digits);
    if (minor === 0 || minor >= 100_000_000_000_000) {
      invalid++;
      continue;
    }
    const out = t.type ? t.type === "DEBIT" : value < 0;
    const externalId = bankExternalId(t);
    if (seen.has(externalId)) continue;
    seen.add(externalId);
    let description = (t.description || t.descriptionRaw || "").replace(/\s+/g, " ").trim();
    const n = t.creditCardMetadata?.installmentNumber;
    const total = t.creditCardMetadata?.totalInstallments;
    if (n && total && total > 1 && !description.includes(`${n}/${total}`)) description += ` (${n}/${total})`;
    rows.push({ date, amountMinor: out ? -minor : minor, description: description.slice(0, 200), externalId });
  }
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return { rows, invalid };
}

/**
 * The balance a linked account should show, in minor units (ADR-063). A bank
 * account shows what the bank has. A card shows minus its used limit
 * (credit limit − available limit, which counts future installments, like the
 * app's committed card balance); when the limit is unknown, the provider's
 * balance (Open Finance gives the used limit there too). Null when the bank
 * gave nothing usable.
 */
export function bankBalance(
  kind: "bank" | "card",
  b: ProviderBalance,
  digits: number,
): { balanceMinor: number; limitMinor: number | null } | null {
  const toMinor = (n: number | null | undefined) =>
    typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e12 ? Math.round(n * 10 ** digits) : null;
  if (kind === "bank") {
    const balanceMinor = toMinor(b.balance);
    return balanceMinor === null ? null : { balanceMinor, limitMinor: null };
  }
  const limit = toMinor(b.creditLimit);
  const available = toMinor(b.availableCreditLimit);
  const limitMinor = limit !== null && limit > 0 ? limit : null;
  const used = limitMinor !== null && available !== null ? limitMinor - available : toMinor(b.balance);
  if (used === null) return null;
  // `0 - 0` would be -0.
  return { balanceMinor: used === 0 ? 0 : -used, limitMinor };
}

/** Item ids typed by the member: one per line or separated by commas/spaces. */
export function parseItemIds(text: string): string[] {
  const ids = text
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set(ids)];
}
