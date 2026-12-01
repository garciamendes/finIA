import { describe, expect, it } from "vitest";
import { csvCell, csvConventions, decimalAmount, toCsv } from "./csv";

describe("export csv", () => {
  it("quotes and guards cells", () => {
    expect(csvCell("plain", ",")).toBe("plain");
    expect(csvCell("a,b", ",")).toBe('"a,b"');
    expect(csvCell('say "hi"', ";")).toBe('"say ""hi"""');
    expect(csvCell("=HYPERLINK(1)", ",")).toBe("'=HYPERLINK(1)");
    expect(csvCell("-cmd", ",")).toBe("'-cmd");
    expect(csvCell("line\nbreak", ",")).toBe('"line\nbreak"');
    expect(csvCell(null, ",")).toBe("");
  });
  it("formats amounts without guarding them", () => {
    expect(decimalAmount(-123450, 2, ",").raw).toBe("-1234,50");
    expect(decimalAmount(5, 2, ".").raw).toBe("0.05");
    expect(decimalAmount(1500, 0, ".").raw).toBe("1500");
    expect(toCsv(["a", "b"], [[decimalAmount(-100, 2, "."), "=x"]], ",")).toBe("﻿a,b\r\n-1.00,'=x\r\n");
    expect(toCsv(["v"], [[decimalAmount(-100, 2, ",")]], ",")).toBe('﻿v\r\n"-1,00"\r\n');
  });
  it("picks conventions per locale", () => {
    expect(csvConventions("pt-BR")).toEqual({ delimiter: ";", decimal: "," });
    expect(csvConventions("en")).toEqual({ delimiter: ",", decimal: "." });
  });
});
