import { dueDate, invoiceMonthFor } from "@/features/cards/invoice";
import { addMonths, monthStart } from "@/lib/dates";

/**
 * Progress of installment purchases ("compras parceladas"), computed from the
 * installments the caller can see. An installment counts as paid when:
 * - it was marked as paid (`paidOn`), or
 * - on a credit card, the due date of its invoice is in the past, or
 * - on any other account, its day has come and it is not waiting for
 *   "Did you pay it?" (ADR-062).
 * The card rule is an approximation: an invoice paid early still counts its
 * installments as pending until the due date passes (ADR-053).
 */

export type InstallmentRow = {
  planId: string;
  transactionId: string;
  number: number;
  /** Installments in the plan (2 to 24). */
  count: number;
  amountMinor: number;
  occurredOn: string;
  invoiceMonth: string | null;
  paidOn: string | null;
  /** Waiting for "Did you pay it?" (only off a card, ADR-061/062). */
  awaiting?: boolean;
  description: string | null;
  account: { id: string; name: string };
  /** Closing and due day when the account is a credit card. */
  card: { closingDay: number; dueDay: number } | null;
  category: { name: string; icon: string; color: string } | null;
};

export type PlanProgress = {
  planId: string;
  description: string | null;
  account: { id: string; name: string };
  isCard: boolean;
  category: InstallmentRow["category"];
  count: number;
  /** Sum of the visible installments (deleted ones are left out). */
  totalMinor: number;
  /** Value of a regular installment (the last one; the first may carry the leftover cents). */
  installmentMinor: number;
  paidCount: number;
  paidMinor: number;
  remainingCount: number;
  remainingMinor: number;
  /** Next installment to pay, null when the plan is finished. */
  next: { number: number; dueOn: string; amountMinor: number; transactionId: string } | null;
  /** Due date of the last installment. */
  endsOn: string;
  firstTransactionId: string;
  finished: boolean;
};

export type MonthLoad = {
  /** YYYY-MM-01 */
  month: string;
  amountMinor: number;
  /** Plans whose last installment is due this month (description, else category name). */
  ending: { planId: string; name: string | null }[];
};

export type InstallmentsOverview = {
  active: PlanProgress[];
  finished: PlanProgress[];
  remainingMinor: number;
  /** Pending installments due in the current calendar month. */
  thisMonthMinor: number;
  /** What is still due per month, from the current month to the last one. */
  months: MonthLoad[];
};

/** Day the installment is paid: the invoice due date on a card, else its own day. */
export function installmentDueOn(row: Pick<InstallmentRow, "occurredOn" | "invoiceMonth" | "card">): string {
  if (!row.card) return row.occurredOn;
  const month = row.invoiceMonth ?? invoiceMonthFor(row.occurredOn, row.card.closingDay);
  return dueDate(month, row.card.closingDay, row.card.dueDay);
}

export function isInstallmentPaid(row: InstallmentRow, today: string): boolean {
  if (row.paidOn !== null) return true;
  return row.card ? installmentDueOn(row) < today : row.occurredOn <= today && !row.awaiting;
}

export function planProgress(rows: InstallmentRow[], today: string): PlanProgress {
  const sorted = [...rows].sort((a, b) => a.number - b.number);
  const first = sorted[0];
  const last = sorted.at(-1);
  if (!first || !last) throw new RangeError("rows");
  let paidCount = 0;
  let paidMinor = 0;
  let next: PlanProgress["next"] = null;
  for (const row of sorted) {
    if (isInstallmentPaid(row, today)) {
      paidCount += 1;
      paidMinor += row.amountMinor;
    } else if (!next) {
      next = {
        number: row.number,
        dueOn: installmentDueOn(row),
        amountMinor: row.amountMinor,
        transactionId: row.transactionId,
      };
    }
  }
  const totalMinor = sorted.reduce((sum, r) => sum + r.amountMinor, 0);
  return {
    planId: first.planId,
    description: first.description,
    account: first.account,
    isCard: first.card !== null,
    category: first.category,
    count: first.count,
    totalMinor,
    installmentMinor: last.amountMinor,
    paidCount,
    paidMinor,
    remainingCount: sorted.length - paidCount,
    remainingMinor: totalMinor - paidMinor,
    next,
    endsOn: installmentDueOn(last),
    firstTransactionId: first.transactionId,
    finished: paidCount === sorted.length,
  };
}

/**
 * Groups installments by plan and sums what is left. Active plans come
 * soonest-to-finish first; finished plans most recently finished first.
 */
export function installmentsOverview(rows: InstallmentRow[], today: string): InstallmentsOverview {
  const byPlan = new Map<string, InstallmentRow[]>();
  for (const row of rows) {
    const list = byPlan.get(row.planId);
    if (list) list.push(row);
    else byPlan.set(row.planId, [row]);
  }
  const plans = [...byPlan.values()].map((r) => planProgress(r, today));
  const active = plans
    .filter((p) => !p.finished)
    .sort((a, b) => a.endsOn.localeCompare(b.endsOn) || a.remainingMinor - b.remainingMinor);
  const finished = plans.filter((p) => p.finished).sort((a, b) => b.endsOn.localeCompare(a.endsOn));

  const thisMonth = monthStart(today);
  const load = new Map<string, number>();
  for (const row of rows) {
    if (isInstallmentPaid(row, today)) continue;
    // An overdue installment still weighs on the current month.
    const month = monthStart(installmentDueOn(row));
    const key = month < thisMonth ? thisMonth : month;
    load.set(key, (load.get(key) ?? 0) + row.amountMinor);
  }
  const months: MonthLoad[] = [];
  const lastMonth = [...load.keys()].sort().at(-1);
  if (lastMonth) {
    for (let month = thisMonth; month <= lastMonth; month = addMonths(month, 1)) {
      months.push({
        month,
        amountMinor: load.get(month) ?? 0,
        ending: active
          .filter((p) => (monthStart(p.endsOn) < thisMonth ? thisMonth : monthStart(p.endsOn)) === month)
          .map((p) => ({ planId: p.planId, name: p.description ?? p.category?.name ?? null })),
      });
    }
  }
  return {
    active,
    finished,
    remainingMinor: active.reduce((sum, p) => sum + p.remainingMinor, 0),
    thisMonthMinor: load.get(thisMonth) ?? 0,
    months,
  };
}
