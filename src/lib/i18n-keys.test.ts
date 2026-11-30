import { describe, expect, it } from "vitest";
import en from "../../messages/en.json";
import ptBR from "../../messages/pt-BR.json";
import { compareMessageKeys, flattenKeys } from "./i18n-keys";

describe("i18n catalogs", () => {
  it("flattens nested keys", () => {
    expect([...flattenKeys({ a: { b: "x", c: { d: "y" } } }).keys()]).toEqual(["a.b", "a.c.d"]);
  });

  it("reports missing and empty keys", () => {
    expect(compareMessageKeys({ en: { a: "x", b: "y" }, "pt-BR": { a: "" } })).toEqual([
      'pt-BR has an empty value for "a"',
      'pt-BR is missing "b"',
    ]);
  });

  it("en and pt-BR have identical keys", () => {
    expect(compareMessageKeys({ en, "pt-BR": ptBR })).toEqual([]);
  });
});
