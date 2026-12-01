import { describe, expect, it } from "vitest";
import { parseStatementAmount } from "./amount";
import { detectDelimiter, parseCsv } from "./csv";
import { detectDateFormat, parseStatementDate } from "./dates";
import { decodeStatement, hashString } from "./decode";
import { markDuplicates } from "./duplicates";
import { applyMapping, guessMapping } from "./mapping";
import { merchantKey } from "./merchant";
import { parseOfx } from "./ofx";
import { historyMap, suggestCategory, type CategoryRef } from "./suggest";

describe("decodeStatement", () => {
  it("reads UTF-8 and drops the BOM", () => {
    expect(decodeStatement(new TextEncoder().encode("﻿Descrição"))).toBe("Descrição");
  });
  it("falls back to Windows-1252", () => {
    expect(decodeStatement(new Uint8Array([0x44, 0x65, 0x73, 0x63, 0x72, 0x69, 0xe7, 0xe3, 0x6f]))).toBe("Descrição");
  });
  it("hashes deterministically", () => {
    expect(hashString("abc")).toBe(hashString("abc"));
    expect(hashString("abc")).not.toBe(hashString("abd"));
    expect(hashString("abc")).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("parseCsv", () => {
  it("detects the delimiter and handles quotes", () => {
    const text = 'Data;Descrição;Valor\r\n01/11/2026;"Padaria; centro";-12,50\r\n02/11/2026;"Diz ""oi""";100,00\r\n';
    expect(detectDelimiter(text)).toBe(";");
    expect(parseCsv(text)).toEqual([
      ["Data", "Descrição", "Valor"],
      ["01/11/2026", "Padaria; centro", "-12,50"],
      ["02/11/2026", 'Diz "oi"', "100,00"],
    ]);
  });
  it("detects commas", () => {
    expect(detectDelimiter("date,description,amount\n2026-11-01,Coffee,-3.50\n")).toBe(",");
  });
});

describe("parseStatementAmount", () => {
  it.each([
    ["1.234,56", 123456],
    ["1,234.56", 123456],
    ["-12,30", -1230],
    ["R$ -12,30", -1230],
    ["-R$ 12,30", -1230],
    ["(12.30)", -1230],
    ["12,30 D", -1230],
    ["12,30 C", 1230],
    ["12.30-", -1230],
    ["1.234", 123400],
    ["0,5", 50],
    ["12", 1200],
    ["+45.00", 4500],
    ["12,345", 1234500],
    ["1.234.567,89", 123456789],
  ])("%s → %d", (raw, expected) => {
    expect(parseStatementAmount(raw)).toBe(expected);
  });
  it("returns null for text", () => {
    expect(parseStatementAmount("abc")).toBeNull();
    expect(parseStatementAmount("")).toBeNull();
  });
  it("respects currency digits", () => {
    expect(parseStatementAmount("1.500", 0)).toBe(1500);
    expect(parseStatementAmount("12,345", 3)).toBe(12345);
  });
});

describe("dates", () => {
  it("parses each format", () => {
    expect(parseStatementDate("31/01/2026", "dmy")).toBe("2026-01-31");
    expect(parseStatementDate("01/31/26", "mdy")).toBe("2026-01-31");
    expect(parseStatementDate("2026-01-31", "ymd")).toBe("2026-01-31");
    expect(parseStatementDate("20260131", "ymd")).toBe("2026-01-31");
    expect(parseStatementDate("31/02/2026", "dmy")).toBeNull();
  });
  it("detects the format, day-first when ambiguous", () => {
    expect(detectDateFormat(["01/02/2026", "03/04/2026"])).toBe("dmy");
    expect(detectDateFormat(["01/13/2026", "02/28/2026"])).toBe("mdy");
    expect(detectDateFormat(["2026-11-01"])).toBe("ymd");
    expect(detectDateFormat(["hello"])).toBeNull();
  });
});

describe("CSV mapping", () => {
  it("guesses a Brazilian bank export", () => {
    const rows = parseCsv(
      "Data;Histórico;Valor;Saldo\n01/11/2026;PIX ENVIADO Maria;-50,00;950,00\n03/11/2026;SALARIO;5.000,00;5.950,00\n",
    );
    const mapping = guessMapping(rows)!;
    expect(mapping).toMatchObject({
      hasHeader: true,
      date: 0,
      dateFormat: "dmy",
      description: 1,
      amount: { kind: "single", column: 2 },
    });
    const { rows: out, invalidLines } = applyMapping(rows, mapping);
    expect(invalidLines).toEqual([]);
    expect(out.map((r) => [r.date, r.amountMinor, r.description])).toEqual([
      ["2026-11-01", -5000, "PIX ENVIADO Maria"],
      ["2026-11-03", 500000, "SALARIO"],
    ]);
  });
  it("supports debit and credit columns", () => {
    const rows = parseCsv("date,description,debit,credit\n2026-11-01,Coffee,3.50,\n2026-11-02,Refund,,10.00\n");
    const mapping = guessMapping(rows)!;
    expect(mapping.amount).toEqual({ kind: "split", debit: 2, credit: 3 });
    expect(applyMapping(rows, mapping).rows.map((r) => r.amountMinor)).toEqual([-350, 1000]);
  });
  it("works without a header and can invert signs", () => {
    const rows = parseCsv("05/11/2026,Livraria,89.90\n06/11/2026,Mercado,120.00\n");
    const mapping = guessMapping(rows)!;
    expect(mapping.hasHeader).toBe(false);
    const out = applyMapping(rows, { ...mapping, invert: true }).rows;
    expect(out.map((r) => r.amountMinor)).toEqual([-8990, -12000]);
  });
  it("reports unreadable lines and keeps identical lines apart", () => {
    const rows = parseCsv("Data;Descrição;Valor\n01/11/2026;Café;-5,00\n01/11/2026;Café;-5,00\nxx;Bad;1\n");
    const { rows: out, invalidLines } = applyMapping(rows, guessMapping(rows)!);
    expect(out).toHaveLength(2);
    expect(out[0]!.externalId).not.toBe(out[1]!.externalId);
    expect(invalidLines).toEqual([4]);
    // Same file again → same ids.
    expect(applyMapping(rows, guessMapping(rows)!).rows.map((r) => r.externalId)).toEqual(out.map((r) => r.externalId));
  });
});

describe("parseOfx", () => {
  const sgml = `OFXHEADER:100
DATA:OFXSGML
CHARSET:1252

<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL
<BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261101120000[-3:BRT]<TRNAMT>-45.90<FITID>A1<MEMO>COMPRA IFOOD *RESTAURANTE
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261105<TRNAMT>5000.00<FITID>A2<NAME>EMPRESA LTDA<MEMO>SALARIO
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  it("reads OFX 1.x SGML", () => {
    const st = parseOfx(sgml);
    expect(st.currency).toBe("BRL");
    expect(st.rows).toEqual([
      { date: "2026-11-01", amountMinor: -4590, description: "COMPRA IFOOD *RESTAURANTE", externalId: "ofx:A1" },
      { date: "2026-11-05", amountMinor: 500000, description: "EMPRESA LTDA SALARIO", externalId: "ofx:A2" },
    ]);
  });
  it("reads OFX 2.x XML", () => {
    const xml = `<?xml version="1.0"?><OFX><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>USD</CURDEF><BANKTRANLIST>
<STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20261110</DTPOSTED><TRNAMT>-12.00</TRNAMT><FITID>X9</FITID><NAME>Tom &amp; Jerry</NAME></STMTTRN>
</BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`;
    expect(parseOfx(xml).rows).toEqual([
      { date: "2026-11-10", amountMinor: -1200, description: "Tom & Jerry", externalId: "ofx:X9" },
    ]);
  });
  it("rejects other files", () => {
    expect(() => parseOfx("date,amount")).toThrow("not_ofx");
  });
});

describe("markDuplicates", () => {
  const row = (date: string, amountMinor: number, externalId = `x-${date}-${amountMinor}`) => ({
    date,
    amountMinor,
    description: "",
    externalId,
  });
  it("matches bank ids exactly and amounts within 3 days, one to one", () => {
    const existing = [
      { id: "e1", date: "2026-11-01", amountMinor: -500, externalId: "ofx:A1" },
      { id: "e2", date: "2026-11-03", amountMinor: -350, externalId: null },
    ];
    const rows = [
      row("2026-11-01", -500, "ofx:A1"),
      row("2026-11-04", -350),
      row("2026-11-04", -350),
      row("2026-11-20", -350),
    ];
    expect(markDuplicates(rows, existing).map((s) => s.kind)).toEqual(["exact", "possible", "new", "new"]);
  });
  it("prefers the closest date", () => {
    const existing = [
      { id: "far", date: "2026-11-01", amountMinor: -100, externalId: null },
      { id: "near", date: "2026-11-04", amountMinor: -100, externalId: null },
    ];
    expect(markDuplicates([row("2026-11-04", -100)], existing)[0]).toEqual({ kind: "possible", matchId: "near" });
  });
});

describe("categories", () => {
  it("builds merchant keys", () => {
    expect(merchantKey("COMPRA CARTAO DEB 12/03 IFOOD*RESTAURANTE SP")).toBe("ifood restaurante");
    expect(merchantKey("PIX ENVIADO - João da Silva")).toBe("joao silva");
    expect(merchantKey("UBER *TRIP HELP.UBER.COM")).toBe("uber trip help");
  });
  const categories: CategoryRef[] = [
    { id: "food", name: "Restaurantes", kind: "expense", archived: false },
    { id: "ride", name: "Aplicativos de corrida", kind: "expense", archived: false },
    { id: "groc", name: "Mercado", kind: "expense", archived: false },
    { id: "old", name: "Old", kind: "expense", archived: true },
    { id: "sal", name: "Salário", kind: "income", archived: false },
  ];
  it("prefers learned, then history, then keywords", () => {
    const learned = new Map([["expense:ifood restaurante", "groc"]]);
    const history = historyMap([
      { description: "Padaria Pão Quente", kind: "expense", categoryId: "food" },
      { description: "PADARIA PAO QUENTE 123", kind: "expense", categoryId: "food" },
      { description: "Padaria pao quente", kind: "expense", categoryId: "groc" },
    ]);
    const ctx = { categories, learned, history };
    expect(suggestCategory("IFOOD*RESTAURANTE", "expense", ctx)).toEqual({ categoryId: "groc", source: "learned" });
    expect(suggestCategory("PADARIA PAO QUENTE", "expense", ctx)).toEqual({ categoryId: "food", source: "history" });
    expect(suggestCategory("UBER *TRIP", "expense", ctx)).toEqual({ categoryId: "ride", source: "keyword" });
    expect(suggestCategory("SALARIO NOVEMBRO", "income", ctx)).toEqual({ categoryId: "sal", source: "keyword" });
    expect(suggestCategory("Something else", "expense", ctx)).toBeNull();
  });
  it("ignores archived or wrong-kind categories", () => {
    const ctx = {
      categories,
      learned: new Map([["expense:loja", "old"]]),
      history: new Map([["income:loja", "food"]]),
    };
    expect(suggestCategory("Loja", "expense", ctx)).toBeNull();
    expect(suggestCategory("Loja", "income", ctx)).toBeNull();
  });
});
