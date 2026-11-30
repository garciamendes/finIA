import { addMonths } from "@/lib/dates";

export const MAX_INSTALLMENTS = 24;

/**
 * Splits a purchase into `count` installments in minor units. The cents that
 * do not divide evenly go to the first installment (as card issuers do), so
 * the parts always add up to the total.
 */
export function splitInstallments(totalMinor: number, count: number): number[] {
  if (!Number.isInteger(count) || count < 1) throw new RangeError("count");
  const base = Math.floor(totalMinor / count);
  const rest = totalMinor - base * count;
  return Array.from({ length: count }, (_, i) => (i === 0 ? base + rest : base));
}

/** Dates of each installment: the purchase day, then the same day in the following months. */
export function installmentDates(firstDay: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addMonths(firstDay, i));
}
