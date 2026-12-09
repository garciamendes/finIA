import { describe, expect, it } from "vitest";
import {
  installmentDueOn,
  installmentsOverview,
  isInstallmentPaid,
  planProgress,
  type InstallmentRow,
} from "./progress";

const card = { closingDay: 5, dueDay: 12 };

function plan(
  planId: string,
  firstOn: string,
  amounts: number[],
  opts: { card?: InstallmentRow["card"]; paidOn?: (n: number) => string | null; description?: string } = {},
): InstallmentRow[] {
  return amounts.map((amountMinor, i) => {
    const [y, m, d] = firstOn.split("-").map(Number) as [number, number, number];
    const month = new Date(Date.UTC(y, m - 1 + i, 1));
    const occurredOn = `${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    return {
      planId,
      transactionId: `${planId}-${i + 1}`,
      number: i + 1,
      count: amounts.length,
      amountMinor,
      occurredOn,
      invoiceMonth: null,
      paidOn: opts.paidOn?.(i + 1) ?? null,
      description: opts.description ?? planId,
      account: { id: "acc", name: "Nubank" },
      card: opts.card === undefined ? card : opts.card,
      category: null,
    };
  });
}

describe("installmentDueOn", () => {
  it("uses the invoice due date on a card", () => {
    // Bought on the 10th, after the closing day (5th): next month's invoice, due on the 12th of that month.
    expect(installmentDueOn({ occurredOn: "2026-12-10", invoiceMonth: null, card })).toBe("2027-01-12");
    expect(installmentDueOn({ occurredOn: "2026-12-01", invoiceMonth: null, card })).toBe("2026-12-12");
    expect(installmentDueOn({ occurredOn: "2026-12-01", invoiceMonth: "2027-01-01", card })).toBe("2027-01-12");
  });

  it("uses the entry's own day on other accounts", () => {
    expect(installmentDueOn({ occurredOn: "2026-12-10", invoiceMonth: null, card: null })).toBe("2026-12-10");
  });
});

describe("isInstallmentPaid", () => {
  const [row] = plan("p", "2026-12-01", [1000, 1000]);
  it("counts a card installment as paid after its due date", () => {
    expect(isInstallmentPaid(row!, "2026-12-12")).toBe(false);
    expect(isInstallmentPaid(row!, "2026-12-13")).toBe(true);
  });
  it("counts an installment marked as paid", () => {
    expect(isInstallmentPaid({ ...row!, paidOn: "2026-12-02" }, "2026-12-03")).toBe(true);
  });
  it("counts a non-card installment as paid on its day", () => {
    expect(isInstallmentPaid({ ...row!, card: null }, "2026-12-01")).toBe(true);
    expect(isInstallmentPaid({ ...row!, card: null }, "2026-11-30")).toBe(false);
  });
  it("does not count a non-card installment still waiting for confirmation", () => {
    expect(isInstallmentPaid({ ...row!, card: null, awaiting: true }, "2026-12-05")).toBe(false);
  });
});

describe("planProgress", () => {
  it("adds what was paid and what is left, and finds the next installment", () => {
    const p = planProgress(plan("tv", "2026-10-01", [3334, 3333, 3333]), "2026-11-20");
    expect(p).toMatchObject({
      count: 3,
      totalMinor: 10_000,
      installmentMinor: 3333,
      paidCount: 2,
      paidMinor: 6667,
      remainingCount: 1,
      remainingMinor: 3333,
      next: { number: 3, dueOn: "2026-12-12", amountMinor: 3333, transactionId: "tv-3" },
      endsOn: "2026-12-12",
      finished: false,
    });
  });

  it("is finished when every installment is paid", () => {
    const p = planProgress(plan("old", "2026-01-01", [500, 500]), "2026-12-01");
    expect(p.finished).toBe(true);
    expect(p.next).toBeNull();
    expect(p.remainingMinor).toBe(0);
  });
});

describe("installmentsOverview", () => {
  it("sorts active plans by end date and sums what is due per month", () => {
    const rows = [
      ...plan("long", "2026-12-01", [1000, 1000, 1000, 1000], { description: "Sofá" }),
      ...plan("short", "2026-11-01", [2000, 2000], { description: "Celular" }),
      ...plan("done", "2026-06-01", [700, 700]),
      ...plan("boleto", "2026-12-20", [300, 300], { card: null }),
    ];
    const o = installmentsOverview(rows, "2026-12-06");
    expect(o.active.map((p) => p.planId)).toEqual(["short", "boleto", "long"]);
    expect(o.finished.map((p) => p.planId)).toEqual(["done"]);
    expect(o.remainingMinor).toBe(2000 + 4000 + 600);
    // December: short #2 (due 12/12), long #1 (due 12/12) and boleto #1 (12/20).
    expect(o.thisMonthMinor).toBe(2000 + 1000 + 300);
    expect(o.months.map((m) => [m.month, m.amountMinor, m.ending.map((e) => e.name)])).toEqual([
      ["2026-12-01", 3300, ["Celular"]],
      ["2027-01-01", 1300, ["boleto"]],
      ["2027-02-01", 1000, []],
      ["2027-03-01", 1000, ["Sofá"]],
    ]);
  });

  it("moves to the next month once this month's installments are paid", () => {
    const o = installmentsOverview(plan("tv", "2026-11-01", [900, 900, 900]), "2026-12-13");
    expect(o.thisMonthMinor).toBe(0);
    expect(o.months.map((m) => [m.month, m.amountMinor])).toEqual([
      ["2026-12-01", 0],
      ["2027-01-01", 900],
    ]);
  });

  it("is empty without installments", () => {
    expect(installmentsOverview([], "2026-12-06")).toEqual({
      active: [],
      finished: [],
      remainingMinor: 0,
      thisMonthMinor: 0,
      months: [],
    });
  });
});
