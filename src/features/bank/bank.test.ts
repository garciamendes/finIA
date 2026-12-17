import { describe, expect, it, vi } from "vitest";
import { bankBalance, bankDay, bankExternalId, parseItemIds, toImportRows, type BankTransaction } from "./rows";

vi.mock("server-only", () => ({}));

const opts = { timeZone: "America/Sao_Paulo", digits: 2, today: "2026-12-05" };
const line = (patch: Partial<BankTransaction>): BankTransaction => ({
  id: "t1",
  amount: -10,
  date: "2026-12-01T15:00:00.000Z",
  type: "DEBIT",
  status: "POSTED",
  description: "Padaria",
  ...patch,
});

describe("bankDay", () => {
  it("keeps midnight UTC as the calendar day", () => {
    expect(bankDay("2026-12-01T00:00:00.000Z", "America/Sao_Paulo")).toBe("2026-12-01");
  });
  it("converts other instants to the household day", () => {
    expect(bankDay("2026-12-01T02:30:00.000Z", "America/Sao_Paulo")).toBe("2026-11-30");
    expect(bankDay("2026-12-01T03:00:00.000Z", "America/Sao_Paulo")).toBe("2026-12-01");
  });
  it("rejects garbage", () => {
    expect(bankDay("yesterday", "America/Sao_Paulo")).toBeNull();
  });
});

describe("toImportRows", () => {
  it("signs by DEBIT/CREDIT, whatever the amount sign", () => {
    const { rows } = toImportRows(
      [
        line({ id: "a", amount: 25.5, type: "DEBIT" }),
        line({ id: "b", amount: -25.5, type: "DEBIT" }),
        line({ id: "c", amount: 100, type: "CREDIT" }),
      ],
      opts,
    );
    expect(rows.map((r) => r.amountMinor)).toEqual([-2550, -2550, 10000]);
  });
  it("uses the amount sign when there is no type", () => {
    const { rows } = toImportRows([line({ type: null, amount: 3 })], opts);
    expect(rows[0]!.amountMinor).toBe(300);
  });
  it("prefers the amount in the account currency", () => {
    const { rows } = toImportRows([line({ amount: 10, amountInAccountCurrency: 52.37 })], opts);
    expect(rows[0]!.amountMinor).toBe(-5237);
  });
  it("skips pending, future and repeated lines; counts unreadable ones", () => {
    const { rows, invalid } = toImportRows(
      [
        line({ id: "p", status: "PENDING" }),
        line({ id: "f", date: "2027-01-05T00:00:00.000Z" }),
        line({ id: "x", amount: 0 }),
        line({ id: "y", date: "nope" }),
        line({ id: "same" }),
        line({ id: "same" }),
      ],
      opts,
    );
    expect(rows).toHaveLength(1);
    expect(invalid).toBe(2);
  });
  it("adds the installment to the description and sorts by date", () => {
    const { rows } = toImportRows(
      [
        line({
          id: "2",
          date: "2026-12-03T00:00:00.000Z",
          description: "Loja",
          creditCardMetadata: { installmentNumber: 3, totalInstallments: 10 },
        }),
        line({ id: "1", date: "2026-11-20T00:00:00.000Z", description: "  Mercado   Bom " }),
      ],
      opts,
    );
    expect(rows.map((r) => r.description)).toEqual(["Mercado Bom", "Loja (3/10)"]);
  });
});

describe("bankExternalId", () => {
  it("prefers the bank's own Open Finance id", () => {
    expect(bankExternalId({ id: "x", providerId: "abc" })).toBe("of:abc");
    expect(bankExternalId({ id: "x", providerId: null })).toBe("pluggy:x");
  });
  it("stays within 100 characters", () => {
    expect(bankExternalId({ id: "x", providerId: "a".repeat(200) }).length).toBeLessThanOrEqual(100);
  });
});

describe("parseItemIds", () => {
  it("splits on lines, commas and spaces, without repeats", () => {
    expect(parseItemIds("a-1\nb-2, a-1  c-3")).toEqual(["a-1", "b-2", "c-3"]);
  });
});

describe("bankBalance", () => {
  it("uses the bank balance of an account", () => {
    expect(bankBalance("bank", { balance: 1234.56 }, 2)).toEqual({ balanceMinor: 123456, limitMinor: null });
    expect(bankBalance("bank", { balance: -10.1 }, 2)).toEqual({ balanceMinor: -1010, limitMinor: null });
  });
  it("shows minus the used limit on a card, with the limit", () => {
    expect(bankBalance("card", { balance: 300, creditLimit: 5000, availableCreditLimit: 3800.5 }, 2)).toEqual({
      balanceMinor: -119950,
      limitMinor: 500000,
    });
  });
  it("falls back to the card balance when the limit is unknown", () => {
    expect(bankBalance("card", { balance: 450 }, 2)).toEqual({ balanceMinor: -45000, limitMinor: null });
    expect(bankBalance("card", { balance: 0, creditLimit: 1000, availableCreditLimit: 1000 }, 2)).toEqual({
      balanceMinor: 0,
      limitMinor: 100000,
    });
  });
  it("gives nothing when the bank sent no number", () => {
    expect(bankBalance("bank", { balance: null }, 2)).toBeNull();
    expect(bankBalance("card", {}, 2)).toBeNull();
    expect(bankBalance("bank", { balance: Number.NaN }, 2)).toBeNull();
  });
});
