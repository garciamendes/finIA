import { describe, expect, it } from "vitest";
import { activeFilterCount, createTransactionSchema, parseFilters } from "./schemas";

const base = {
  id: "11111111-1111-4111-8111-111111111111",
  householdId: "22222222-2222-4222-8222-222222222222",
  amountMinor: 1990,
  accountId: "33333333-3333-4333-8333-333333333333",
  toAccountId: null,
  categoryId: null,
  occurredOn: "2026-11-30",
};

describe("transaction schemas", () => {
  it("accepts an expense and normalizes empty text to null", () => {
    const parsed = createTransactionSchema.parse({ ...base, type: "expense", description: "  ", tags: ["trip"] });
    expect(parsed.description).toBeNull();
    expect(parsed.notes).toBeNull();
    expect(parsed.tags).toEqual(["trip"]);
  });

  it("requires a different destination for transfers and no category", () => {
    expect(createTransactionSchema.safeParse({ ...base, type: "transfer" }).success).toBe(false);
    expect(createTransactionSchema.safeParse({ ...base, type: "transfer", toAccountId: base.accountId }).success).toBe(
      false,
    );
    const other = "44444444-4444-4444-8444-444444444444";
    expect(createTransactionSchema.safeParse({ ...base, type: "transfer", toAccountId: other }).success).toBe(true);
    expect(
      createTransactionSchema.safeParse({ ...base, type: "transfer", toAccountId: other, categoryId: other }).success,
    ).toBe(false);
    expect(createTransactionSchema.safeParse({ ...base, type: "expense", toAccountId: other }).success).toBe(false);
  });

  it("rejects zero, negative and fractional amounts and bad dates", () => {
    for (const amountMinor of [0, -5, 1.5]) {
      expect(createTransactionSchema.safeParse({ ...base, type: "expense", amountMinor }).success).toBe(false);
    }
    expect(createTransactionSchema.safeParse({ ...base, type: "expense", occurredOn: "2026-13-01" }).success).toBe(
      false,
    );
  });

  it("parses filters leniently from search params", () => {
    const filters = parseFilters({
      q: "mercado",
      type: "bogus",
      from: "2026-11-01",
      min: "1000",
      accountId: "nope",
      to: "",
    });
    expect(filters).toEqual({ q: "mercado", from: "2026-11-01", min: 1000 });
    expect(activeFilterCount(filters)).toBe(2);
  });
});
