import { describe, expect, it } from "vitest";
import { currentInvoiceMonth, dueDate, invoiceMonthFor, invoicePeriod, invoiceStatus } from "./invoice";

describe("invoiceMonthFor", () => {
  it("puts purchases before the closing day in this month's invoice", () => {
    expect(invoiceMonthFor("2026-03-04", 5)).toBe("2026-03-01");
  });
  it("puts purchases on or after the closing day in the next invoice", () => {
    expect(invoiceMonthFor("2026-03-05", 5)).toBe("2026-04-01");
    expect(invoiceMonthFor("2026-12-20", 5)).toBe("2027-01-01");
  });
  it("clamps the closing day in short months", () => {
    expect(invoiceMonthFor("2026-02-27", 30)).toBe("2026-02-01");
    expect(invoiceMonthFor("2026-02-28", 30)).toBe("2026-03-01");
  });
});

describe("dueDate", () => {
  it("is in the closing month when the due day comes later", () => {
    expect(dueDate("2026-03-01", 3, 10)).toBe("2026-03-10");
  });
  it("is in the next month when the due day comes first", () => {
    expect(dueDate("2026-03-01", 25, 5)).toBe("2026-04-05");
    expect(dueDate("2026-12-01", 25, 5)).toBe("2027-01-05");
  });
  it("clamps to short months", () => {
    expect(dueDate("2026-01-01", 20, 31)).toBe("2026-01-31");
    expect(dueDate("2026-02-01", 20, 31)).toBe("2026-02-28");
  });
});

describe("invoicePeriod and status", () => {
  const period = invoicePeriod("2026-03-01", 5, 12);
  it("spans from the previous closing date", () => {
    expect(period).toEqual({ month: "2026-03-01", opensOn: "2026-02-05", closesOn: "2026-03-05", dueOn: "2026-03-12" });
  });
  it("is open before closing, then closed, paid or overdue", () => {
    expect(invoiceStatus({ today: "2026-03-04", period, total: 1000, paid: 0 })).toBe("open");
    expect(invoiceStatus({ today: "2026-03-06", period, total: 1000, paid: 0 })).toBe("closed");
    expect(invoiceStatus({ today: "2026-03-12", period, total: 1000, paid: 400 })).toBe("closed");
    expect(invoiceStatus({ today: "2026-03-13", period, total: 1000, paid: 400 })).toBe("overdue");
    expect(invoiceStatus({ today: "2026-03-13", period, total: 1000, paid: 1000 })).toBe("paid");
    expect(invoiceStatus({ today: "2026-03-13", period, total: 0, paid: 0 })).toBe("paid");
  });
  it("knows the current invoice", () => {
    expect(currentInvoiceMonth("2026-11-30", 3)).toBe("2026-12-01");
  });
});
