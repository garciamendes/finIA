import { describe, expect, it } from "vitest";
import { unverifiedNumbers } from "@/lib/ai/numbers";
import { redact, redactField } from "@/lib/ai/redact";
import { usageMonth, usageState } from "@/lib/ai/usage";
import { formatMoney } from "@/lib/money";
import { findAnomalies, findDuplicates, findSpikes, findSubscriptions, type AnomalyTransaction } from "./anomalies";
import { runTool, ToolInputError, toolInputSchemas, type ToolContext } from "./chat-tools";
import {
  appearsIn,
  refList,
  resolveDate,
  resolveEntry,
  resolveReceipt,
  resolveReceiptAccount,
  type CategoryOption,
  type EntryModelOutput,
  type ResolveContext,
} from "./entry";
import { explainAnomalyFacts, explainSimulationFacts } from "./explain";
import { chatInputSchema } from "./schemas";
import { simulate } from "./simulate";
import { factsForModel, monthFacts } from "./summary";

const brl = (minor: number) => formatMoney(minor, "BRL", "pt-BR");

describe("redaction", () => {
  it("removes e-mails, documents, cards, phones and long numbers", () => {
    const text =
      "pix para ana@example.com cpf 123.456.789-09 cnpj 12.345.678/0001-90 cartão 4111 1111 1111 1111 tel (11) 91234-5678 conta 123456789";
    const out = redact(text);
    expect(out).not.toMatch(/ana@example|123\.456|12\.345\.678|4111|91234|123456789/);
    expect(out).toContain("[email]");
    expect(out).toContain("[doc]");
  });

  it("keeps amounts and dates readable", () => {
    expect(redact("gastei 45 no mercado ontem")).toBe("gastei 45 no mercado ontem");
    expect(redact("R$ 1.234,56 em 12/03")).toBe("R$ 1.234,56 em 12/03");
  });

  it("trims fields", () => {
    expect(redactField("  Uber   trip  ")).toBe("Uber trip");
    expect(redactField(null)).toBe("");
    expect(redactField("x".repeat(300), 10)).toHaveLength(10);
  });
});

describe("number guard", () => {
  const facts = [JSON.stringify({ spending: brl(123456), rate: "12%", up: brl(4500) })];

  it("accepts numbers copied from the facts in any format", () => {
    expect(unverifiedNumbers(`Você gastou ${brl(123456)} (12%), R$ 45 a mais.`, facts)).toEqual([]);
    expect(unverifiedNumbers("You spent 1,234.56 this month", facts)).toEqual([]);
    expect(unverifiedNumbers("cerca de R$ 1.234", facts)).toEqual([]);
  });

  it("rejects numbers the model computed or invented", () => {
    expect(unverifiedNumbers("Isso dá R$ 1.279,56 no total", facts)).toEqual(["127956"]);
    expect(unverifiedNumbers("um aumento de 37%", facts)).toEqual(["37"]);
  });

  it("allows single digits (counts like '3 categories')", () => {
    expect(unverifiedNumbers("3 categorias subiram", facts)).toEqual([]);
  });
});

describe("usage", () => {
  it("counts per UTC month", () => {
    expect(usageMonth(new Date("2026-12-31T23:59:59Z"))).toBe("2026-12-01");
    expect(usageMonth(new Date("2027-01-01T00:00:00Z"))).toBe("2027-01-01");
  });

  it("reports the cap", () => {
    expect(usageState(250, 1000)).toEqual({ usedTokens: 250, capTokens: 1000, percent: 25, exhausted: false });
    expect(usageState(1200, 1000)).toMatchObject({ percent: 100, exhausted: true });
    expect(usageState(0, 0).exhausted).toBe(true);
  });
});

const cats: CategoryOption[] = [
  { id: "11111111-1111-4111-8111-111111111111", name: "Mercado", kind: "expense", parentName: null },
  { id: "22222222-2222-4222-8222-222222222222", name: "Restaurantes", kind: "expense", parentName: null },
  { id: "33333333-3333-4333-8333-333333333333", name: "Salário", kind: "income", parentName: null },
];

function ctx(learned: Array<[string, string]> = []): ResolveContext {
  return {
    today: "2026-12-02",
    digits: 2,
    categories: refList(cats, "c").byRef,
    accounts: refList([{ id: "acc-1", name: "Nubank", type: "checking" as const }], "a").byRef,
    suggest: {
      categories: cats.map((c) => ({ id: c.id, name: c.name, kind: c.kind, archived: false })),
      learned: new Map(learned),
      history: new Map(),
    },
  };
}

const out = (o: Partial<EntryModelOutput>): EntryModelOutput => ({
  understood: true,
  action: "add",
  type: "expense",
  amountText: "45",
  daysAgo: 1,
  date: null,
  merchant: "mercado",
  category: "c1",
  account: null,
  ...o,
});

describe("natural-language entry", () => {
  it("builds a proposal with the amount and date computed by code", () => {
    const r = resolveEntry("gastei 45 na feira ontem", out({ merchant: "feira do bairro" }), ctx());
    expect(r).toEqual({
      ok: true,
      proposal: {
        action: "add",
        type: "expense",
        amountMinor: 4500,
        occurredOn: "2026-12-01",
        description: "Feira do bairro",
        categoryId: cats[0]!.id,
        categorySource: "ai",
        accountId: null,
      },
    });
  });

  it("rejects an amount the user did not type", () => {
    expect(resolveEntry("gastei 45 no mercado", out({ amountText: "54" }), ctx())).toEqual({
      ok: false,
      reason: "no_amount",
    });
    expect(resolveEntry("almocei no centro", out({ amountText: "" }), ctx())).toMatchObject({ ok: false });
  });

  it("reads Brazilian and English amounts", () => {
    const r = resolveEntry("paguei R$ 1.234,50 de aluguel", out({ amountText: "R$ 1.234,50" }), ctx());
    expect(r.ok && r.proposal.amountMinor).toBe(123450);
    const e = resolveEntry("spent $12.30 on lunch", out({ amountText: "$12.30" }), ctx());
    expect(e.ok && e.proposal.amountMinor).toBe(1230);
  });

  it("prefers the learned merchant map over the model's category", () => {
    const r = resolveEntry(
      "45 no ifood",
      out({ merchant: "iFood", category: "c1" }),
      ctx([["expense:ifood", cats[1]!.id]]),
    );
    expect(r.ok && r.proposal).toMatchObject({ categoryId: cats[1]!.id, categorySource: "learned" });
  });

  it("ignores a category of the wrong kind or an invented ref, and maps account refs", () => {
    const wrong = resolveEntry("recebi 45", out({ type: "income", merchant: "Pix", category: "c1" }), ctx());
    expect(wrong.ok && wrong.proposal.categoryId).toBeNull();
    const invented = resolveEntry("gastei 45", out({ merchant: "Algo", category: "c99", account: "a1" }), ctx());
    expect(invented.ok && invented.proposal).toMatchObject({ categoryId: null, accountId: "acc-1" });
  });

  it("returns not understood", () => {
    expect(resolveEntry("qual meu saldo?", out({ understood: false }), ctx())).toEqual({
      ok: false,
      reason: "not_understood",
    });
  });

  it("accepts only sane dates", () => {
    expect(resolveDate("2026-12-02", "2026-11-28", null)).toBe("2026-11-28");
    expect(resolveDate("2026-12-02", "2026-02-30", 0)).toBe("2026-12-02");
    expect(resolveDate("2026-12-02", "2019-01-01", null)).toBe("2026-12-02");
    expect(resolveDate("2026-12-02", null, 2)).toBe("2026-11-30");
    expect(resolveDate("2026-12-02", null, -5)).toBe("2026-12-02");
    expect(resolveDate("2026-12-02", null, null)).toBe("2026-12-02");
  });

  it("matches spans ignoring case, accents and spaces", () => {
    expect(appearsIn("R$ 45,90", "paguei r$45,90 na padaria")).toBe(true);
    expect(appearsIn("45", "quarenta e cinco")).toBe(false);
  });
});

describe("receipt", () => {
  it("parses total and items, and flags a mismatch", () => {
    const r = resolveReceipt(
      {
        isReceipt: true,
        merchant: "SUPERMERCADO BOM PRECO",
        totalText: "45,90",
        date: "2026-11-30",
        items: [
          { description: "Arroz", amountText: "25,90" },
          { description: "Feijão", amountText: "10,00" },
          { description: "", amountText: "1,00" },
        ],
        category: "c1",
        payment: null,
        account: null,
      },
      ctx(),
    );
    expect(r.ok && r.proposal).toMatchObject({
      totalMinor: 4590,
      occurredOn: "2026-11-30",
      itemsTotalMinor: 3590,
      categoryId: cats[0]!.id,
    });
    expect(r.ok && r.proposal.items).toHaveLength(2);
  });

  it("uses today for a future date and fails without a total", () => {
    const base = { isReceipt: true, merchant: "Loja", items: [], category: null, payment: null, account: null };
    const future = resolveReceipt({ ...base, totalText: "10,00", date: "2027-05-01" }, ctx());
    expect(future.ok && future.proposal.occurredOn).toBe("2026-12-02");
    expect(resolveReceipt({ ...base, totalText: "total", date: null }, ctx())).toEqual({
      ok: false,
      reason: "no_amount",
    });
    expect(resolveReceipt({ ...base, isReceipt: false, totalText: "1", date: null }, ctx())).toMatchObject({
      reason: "not_receipt",
    });
  });
});

describe("receipt account", () => {
  const accounts = refList(
    [
      { id: "chk", name: "Itaú", type: "checking" as const },
      { id: "card", name: "Nubank", type: "credit_card" as const },
      { id: "wallet", name: "Carteira", type: "cash" as const },
    ],
    "a",
  ).byRef;

  it("uses the account printed on the receipt", () => {
    expect(resolveReceiptAccount(null, "a1", accounts)).toBe("chk");
    expect(resolveReceiptAccount("credit", "a2", accounts)).toBe("card");
  });

  it("ignores a printed account that contradicts the payment kind", () => {
    expect(resolveReceiptAccount("credit", "a1", accounts)).toBe("card");
  });

  it("picks the only account of the payment kind, never one of several", () => {
    expect(resolveReceiptAccount("credit", null, accounts)).toBe("card");
    expect(resolveReceiptAccount("cash", null, accounts)).toBe("wallet");
    expect(resolveReceiptAccount("pix", null, accounts)).toBeNull();
    const twoCards = refList(
      [
        { id: "c1", name: "Nubank", type: "credit_card" as const },
        { id: "c2", name: "Inter", type: "credit_card" as const },
      ],
      "a",
    ).byRef;
    expect(resolveReceiptAccount("credit", null, twoCards)).toBeNull();
    expect(resolveReceiptAccount("credit", "a9", twoCards)).toBeNull();
  });

  it("carries payment and account into the proposal", () => {
    const r = resolveReceipt(
      {
        isReceipt: true,
        merchant: "Posto",
        totalText: "200,00",
        date: null,
        items: [],
        category: null,
        payment: "credit",
        account: null,
      },
      { ...ctx(), accounts },
    );
    expect(r.ok && r.proposal).toMatchObject({ payment: "credit", accountId: "card", possibleDuplicate: null });
  });
});

const tx = (o: Partial<AnomalyTransaction> & { id: string; date: string }): AnomalyTransaction => ({
  type: "expense",
  amountMinor: 5990,
  accountId: "acc",
  accountName: "Nubank",
  description: "Netflix.com",
  categoryName: "Lazer",
  scheduled: false,
  ...o,
});

describe("anomalies", () => {
  it("finds a charge repeated within two days on the same account", () => {
    const found = findDuplicates(
      [
        tx({ id: "a", date: "2026-11-20", description: "UBER *TRIP", amountMinor: 2350 }),
        tx({ id: "b", date: "2026-11-21", description: "Uber trip", amountMinor: 2350 }),
        tx({ id: "c", date: "2026-11-21", description: "Uber trip", amountMinor: 2350, accountId: "other" }),
        tx({ id: "d", date: "2026-11-28", description: "Uber trip", amountMinor: 2350 }),
      ],
      "2026-12-02",
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: "duplicate", ids: ["a", "b"], amountMinor: 2350 });
  });

  it("ignores scheduled entries and old pairs", () => {
    expect(
      findDuplicates(
        [tx({ id: "a", date: "2026-11-20", scheduled: true }), tx({ id: "b", date: "2026-11-20", scheduled: true })],
        "2026-12-02",
      ),
    ).toEqual([]);
    expect(
      findDuplicates([tx({ id: "a", date: "2026-08-01" }), tx({ id: "b", date: "2026-08-01" })], "2026-12-02"),
    ).toEqual([]);
  });

  it("finds a monthly charge that is not a recurring rule", () => {
    const found = findSubscriptions(
      [
        tx({ id: "1", date: "2026-09-05" }),
        tx({ id: "2", date: "2026-10-05", amountMinor: 5990 }),
        tx({ id: "3", date: "2026-11-05", amountMinor: 6290 }),
        // A habit, not a subscription: several per month.
        tx({ id: "4", date: "2026-11-02", description: "Padaria", amountMinor: 1000 }),
        tx({ id: "5", date: "2026-11-09", description: "Padaria", amountMinor: 1000 }),
        tx({ id: "6", date: "2026-10-09", description: "Padaria", amountMinor: 1000 }),
        tx({ id: "7", date: "2026-09-09", description: "Padaria", amountMinor: 1000 }),
      ],
      "2026-12-02",
    );
    expect(found).toEqual([
      expect.objectContaining({ kind: "subscription", monthlyMinor: 5990, yearlyMinor: 71880, months: 3 }),
    ]);
  });

  it("skips charges that vary a lot or stopped", () => {
    const varying = [
      tx({ id: "1", date: "2026-09-05", amountMinor: 1000 }),
      tx({ id: "2", date: "2026-10-05", amountMinor: 3000 }),
      tx({ id: "3", date: "2026-11-05", amountMinor: 2000 }),
    ];
    expect(findSubscriptions(varying, "2026-12-02")).toEqual([]);
    const stopped = [
      tx({ id: "1", date: "2026-06-05" }),
      tx({ id: "2", date: "2026-07-05" }),
      tx({ id: "3", date: "2026-08-05" }),
    ];
    expect(findSubscriptions(stopped, "2026-12-02")).toEqual([]);
  });

  it("flags a category far above its usual level", () => {
    const months = (values: number[]) =>
      values.map((totalMinor, i) => ({ month: `2026-${String(9 + i).padStart(2, "0")}-01`, totalMinor }));
    const found = findSpikes(
      [
        { name: "Delivery", months: months([30000, 32000, 28000, 70000]) },
        { name: "Mercado", months: months([80000, 82000, 79000, 90000]) },
        { name: "Novo", months: months([0, 0, 0, 50000]) },
        { name: "Pouco", months: months([1000, 1200, 900, 3000]) },
      ],
      5000,
    );
    expect(found).toEqual([
      {
        kind: "spike",
        key: "spike:Delivery:2026-12-01",
        category: "Delivery",
        month: "2026-12-01",
        amountMinor: 70000,
        averageMinor: 30000,
        increasePercent: 133,
      },
    ]);
  });

  it("caps the list", () => {
    const many = Array.from({ length: 20 }, (_, i) => [
      tx({ id: `a${i}`, date: "2026-11-20", description: `Loja ${String.fromCharCode(97 + i)}`, amountMinor: 100 + i }),
      tx({ id: `b${i}`, date: "2026-11-20", description: `Loja ${String.fromCharCode(97 + i)}`, amountMinor: 100 + i }),
    ]).flat();
    expect(findAnomalies({ today: "2026-12-02", transactions: many, categories: [], minDeltaMinor: 0 })).toHaveLength(
      6,
    );
  });

  it("explains with preformatted values only", () => {
    const facts = explainAnomalyFacts(
      {
        kind: "spike",
        key: "k",
        category: "Delivery",
        month: "2026-12-01",
        amountMinor: 70000,
        averageMinor: 30000,
        increasePercent: 133,
      },
      brl,
    );
    expect(facts).toMatchObject({ spentThisMonth: brl(70000), percentAboveAverage: "133%" });
    expect(JSON.stringify(facts)).not.toMatch(/70000|30000/);
  });
});

describe("what-if simulator", () => {
  const base = {
    today: "2026-12-02",
    extraMonthlyMinor: 30000,
    monthlyIncomeMinor: 800000,
    monthlyExpenseMinor: 700000,
    liquidMinor: 1400000,
    goals: [
      { id: "g1", name: "Viagem", remainingMinor: 600000, suggestedMonthlyMinor: 50000 },
      { id: "g2", name: "Carro", remainingMinor: 300000, suggestedMonthlyMinor: null },
      { id: "g3", name: "Feita", remainingMinor: 0, suggestedMonthlyMinor: null },
    ],
  };

  it("computes savings, rates, emergency months and goal dates", () => {
    const s = simulate(base);
    expect(s).toMatchObject({
      surplusNowMinor: 100000,
      surplusNewMinor: 130000,
      savingsRateNow: 12,
      savingsRateNew: 16,
      extra6Minor: 180000,
      extra12Minor: 360000,
      emergencyMonthsNow: 2,
      emergencyMonthsIn12: 2.5,
    });
    expect(s.goals).toEqual([
      {
        id: "g1",
        name: "Viagem",
        remainingMinor: 600000,
        monthsAtPace: 12,
        monthsWithExtra: 8,
        reachedOn: "2027-08-02",
        monthsSaved: 4,
      },
      {
        id: "g2",
        name: "Carro",
        remainingMinor: 300000,
        monthsAtPace: null,
        monthsWithExtra: 10,
        reachedOn: "2027-10-02",
        monthsSaved: null,
      },
    ]);
  });

  it("handles no income and no extra", () => {
    const s = simulate({ ...base, monthlyIncomeMinor: 0, monthlyExpenseMinor: 0, extraMonthlyMinor: 0 });
    expect(s).toMatchObject({ savingsRateNow: null, emergencyMonthsNow: null, goals: [] });
  });

  it("gives the model formatted facts only", () => {
    const facts = JSON.stringify(explainSimulationFacts(simulate(base), brl));
    expect(facts).toContain(brl(360000));
    expect(facts).not.toContain("360000");
  });
});

describe("monthly summary facts", () => {
  const facts = monthFacts({
    month: "2026-11-01",
    partial: false,
    incomeMinor: 800000,
    expenseMinor: 650000,
    prevIncomeMinor: 800000,
    prevExpenseMinor: 500000,
    categories: [
      { name: "Delivery", thisMinor: 90000, prevMinor: 30000 },
      { name: "Mercado", thisMinor: 120000, prevMinor: 110000 },
      { name: "Transporte", thisMinor: 20000, prevMinor: 40000 },
      { name: "Casa", thisMinor: 0, prevMinor: 0 },
    ],
    overBudget: [{ name: "Delivery", overMinor: 40000 }],
  });

  it("computes totals, change and top movers", () => {
    expect(facts).toMatchObject({ netMinor: 150000, savingsRate: 18, expenseChangePercent: 30 });
    expect(facts.increases.map((c) => c.name)).toEqual(["Delivery", "Mercado"]);
    expect(facts.decreases.map((c) => c.name)).toEqual(["Transporte"]);
  });

  it("formats everything for the model, and the guard accepts a faithful narrative", () => {
    const json = JSON.stringify(factsForModel(facts, brl, "novembro de 2026"));
    expect(json).toContain(brl(650000));
    const good = `Em novembro de 2026 as despesas subiram 30%, puxadas por Delivery (${brl(60000)} a mais).`;
    expect(unverifiedNumbers(good, [json])).toEqual([]);
    const bad = "As despesas subiram 31% e Delivery triplicou para R$ 950,00.";
    expect(unverifiedNumbers(bad, [json])).toEqual(["31", "95000"]);
  });
});

describe("chat tools", () => {
  const toolCtx = {} as ToolContext;

  it("accept only their typed inputs", () => {
    expect(toolInputSchemas.spending_by_category.safeParse({ month: "2026-11" }).success).toBe(true);
    expect(toolInputSchemas.spending_by_category.safeParse({ month: "nov" }).success).toBe(false);
    expect(
      toolInputSchemas.spending_by_category.safeParse({ month: "2026-11", sql: "select * from transactions" }).success,
    ).toBe(false);
    expect(
      toolInputSchemas.search_transactions.safeParse({
        text: "uber",
        type: null,
        category: null,
        from_date: "2026-11-01",
        to_date: null,
        min_amount: null,
        max_amount: null,
      }).success,
    ).toBe(true);
    expect(toolInputSchemas.search_transactions.safeParse({ type: "delete" }).success).toBe(false);
  });

  it("refuse unknown tools and bad input before touching the database", async () => {
    await expect(runTool("run_sql", { query: "drop table transactions" }, toolCtx)).rejects.toBeInstanceOf(
      ToolInputError,
    );
    await expect(runTool("monthly_totals", { from_month: "x" }, toolCtx)).rejects.toBeInstanceOf(ToolInputError);
  });

  it("chat input ends with a short user message", () => {
    expect(chatInputSchema.safeParse({ messages: [{ role: "user", text: "Quanto gastei?" }] }).success).toBe(true);
    expect(chatInputSchema.safeParse({ messages: [{ role: "assistant", text: "Oi" }] }).success).toBe(false);
    expect(chatInputSchema.safeParse({ messages: [{ role: "user", text: "x".repeat(600) }] }).success).toBe(false);
    expect(
      chatInputSchema.safeParse({ messages: Array.from({ length: 13 }, () => ({ role: "user", text: "a" })) }).success,
    ).toBe(false);
  });
});
