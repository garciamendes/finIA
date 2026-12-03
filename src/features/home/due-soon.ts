import { addDays, daysBetween } from "@/lib/dates";

/** Days ahead the "due soon" shelf looks. */
export const DUE_SOON_DAYS = 7;
/** Most cards the shelf shows. */
export const DUE_SOON_MAX = 6;

export type DueSoonUrgency = "late" | "today" | "soon" | "later";

type Dueish = { kind: string; key: string; dueOn: string; accountId?: string; overdue?: boolean };

/**
 * Picks what the home page highlights as "due soon": everything overdue or
 * due within `days`, plus each credit card's nearest unpaid invoice even when
 * it falls later (card bills are what people check most). Soonest first.
 */
export function pickDueSoon<T extends Dueish>(
  items: T[],
  today: string,
  { days = DUE_SOON_DAYS, max = DUE_SOON_MAX }: { days?: number; max?: number } = {},
): T[] {
  const limit = addDays(today, days);
  const sorted = [...items].sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.key.localeCompare(b.key));
  const cards = new Set<string>();
  const picked: T[] = [];
  for (const item of sorted) {
    const firstOfCard = item.kind === "invoice" && item.accountId !== undefined && !cards.has(item.accountId);
    if (item.kind === "invoice" && item.accountId !== undefined) cards.add(item.accountId);
    if (item.dueOn <= limit || firstOfCard) picked.push(item);
  }
  return picked.slice(0, max);
}

/** How pressing a due date is, for colors and wording. */
export function dueUrgency(dueOn: string, today: string, overdue = false): DueSoonUrgency {
  if (overdue || dueOn < today) return "late";
  if (dueOn === today) return "today";
  return daysBetween(today, dueOn) <= 3 ? "soon" : "later";
}
