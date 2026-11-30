import { addMonths, clampedDay, monthStart } from "@/lib/dates";

/**
 * Credit card invoices. An invoice is identified by the month it closes in
 * (YYYY-MM-01). It holds purchases made on or after the previous closing date
 * and before this month's closing date: a purchase on the closing day itself
 * goes to the next invoice ("melhor dia de compra"). The Postgres function
 * `private.card_invoice_month` implements the same rule.
 */

/** Closing date of the invoice for `month` (YYYY-MM-01), clamped to short months. */
export function closingDate(month: string, closingDay: number): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return clampedDay(y, m, closingDay);
}

/** Invoice (closing month) that a purchase made on `day` belongs to. */
export function invoiceMonthFor(day: string, closingDay: number): string {
  const month = monthStart(day);
  return day < closingDate(month, closingDay) ? month : addMonths(month, 1);
}

/** Due date: in the closing month when the due day comes after the closing day, else the month after. */
export function dueDate(month: string, closingDay: number, dueDay: number): string {
  const dueMonth = dueDay > closingDay ? month : addMonths(month, 1);
  const [y, m] = dueMonth.split("-").map(Number) as [number, number];
  return clampedDay(y, m, dueDay);
}

export type InvoicePeriod = {
  month: string;
  /** First purchase day included. */
  opensOn: string;
  /** Purchases on this day go to the next invoice. */
  closesOn: string;
  dueOn: string;
};

export function invoicePeriod(month: string, closingDay: number, dueDay: number): InvoicePeriod {
  return {
    month,
    opensOn: closingDate(addMonths(month, -1), closingDay),
    closesOn: closingDate(month, closingDay),
    dueOn: dueDate(month, closingDay, dueDay),
  };
}

export type InvoiceStatus = "open" | "closed" | "paid" | "overdue";

/**
 * `total` is what was charged (purchases minus refunds), `paid` the payments
 * linked to the invoice. Both in minor units.
 */
export function invoiceStatus(input: {
  today: string;
  period: InvoicePeriod;
  total: number;
  paid: number;
}): InvoiceStatus {
  const { today, period, total, paid } = input;
  if (today < period.closesOn) return "open";
  if (paid >= total) return "paid";
  return today > period.dueOn ? "overdue" : "closed";
}

/** Invoice that is currently open (receiving purchases) on `today`. */
export function currentInvoiceMonth(today: string, closingDay: number): string {
  return invoiceMonthFor(today, closingDay);
}
