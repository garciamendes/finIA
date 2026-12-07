import { describe, expect, it } from "vitest";
import { balanceAfter, type PayableEntry } from "./paid";

const nubank = { id: "nu", name: "Nubank", balanceMinor: 77000 };
const cash = { id: "cash", name: "Cash", balanceMinor: 10000 };
const bill = (over: Partial<PayableEntry> = {}): PayableEntry => ({
  id: "t",
  amountMinor: 12000,
  accountId: "nu",
  occurredOn: "2026-12-10",
  paidOn: null,
  affectsBalance: true,
  ...over,
});

describe("balanceAfter", () => {
  const today = "2026-12-04";
  it("deducting a bill typed in ahead lowers the balance now", () => {
    expect(balanceAfter(bill(), nubank, today, "nu", today)).toBe(65000);
  });
  it("an entry already counted stays counted when deducted from the same account", () => {
    expect(balanceAfter(bill({ occurredOn: "2026-12-02" }), nubank, today, "nu", today)).toBe(77000);
  });
  it("moving it to another account gives it back to the first one", () => {
    const entry = bill({ occurredOn: "2026-12-02" });
    expect(balanceAfter(entry, nubank, today, "cash", today)).toBe(89000);
    expect(balanceAfter(entry, cash, today, "cash", today)).toBe(-2000);
  });
  it("paid outside the wallet: a counted entry leaves the balance, a future one never enters", () => {
    expect(balanceAfter(bill({ occurredOn: "2026-12-02" }), nubank, today, null, today)).toBe(89000);
    expect(balanceAfter(bill(), nubank, today, null, today)).toBe(77000);
  });
  it("a payment dated in the future does not count today", () => {
    expect(balanceAfter(bill({ occurredOn: "2026-12-20" }), nubank, today, "nu", "2026-12-15")).toBe(77000);
  });
  it("a due bill waiting for confirmation is not in the balance yet, so paying takes it out", () => {
    const entry = bill({ occurredOn: "2026-12-02", awaitingReceipt: true });
    expect(balanceAfter(entry, nubank, today, "nu", today)).toBe(65000);
    expect(balanceAfter(entry, nubank, today, null, today)).toBe(77000);
  });
});
