import { describe, expect, it } from "vitest";
import { currencyDigits, formatMoney, keypadToMinor, minorToInput, parseAmount, pressKeypad } from ".";

describe("money", () => {
  it("knows minor digits per currency", () => {
    expect(currencyDigits("BRL")).toBe(2);
    expect(currencyDigits("JPY")).toBe(0);
  });

  it("formats integer minor units per locale", () => {
    expect(formatMoney(123456, "BRL", "pt-BR")).toBe("R$ 1.234,56");
    expect(formatMoney(123456, "USD", "en")).toBe("$1,234.56");
    expect(formatMoney(500, "JPY", "en")).toBe("¥500");
    expect(formatMoney(-990, "BRL", "pt-BR")).toBe("-R$ 9,90");
    expect(formatMoney(990, "BRL", "pt-BR", { signDisplay: "always" })).toBe("+R$ 9,90");
  });

  it("builds amounts on the keypad like a cash register", () => {
    let v = "";
    for (const k of ["1", "2", "3", "4"]) v = pressKeypad(v, k);
    expect(keypadToMinor(v)).toBe(1234);
    v = pressKeypad(v, "backspace");
    expect(keypadToMinor(v)).toBe(123);
    v = pressKeypad(v, "00");
    expect(keypadToMinor(v)).toBe(12300);
    expect(pressKeypad("", "0")).toBe("");
    expect(pressKeypad("12", "x")).toBe("12");
    expect(pressKeypad("12", "clear")).toBe("");
    expect(keypadToMinor("")).toBe(0);
  });

  it("caps keypad input at the maximum amount", () => {
    let v = "";
    for (let i = 0; i < 20; i++) v = pressKeypad(v, "9");
    expect(v.length).toBeLessThanOrEqual(15);
    expect(keypadToMinor(v)).toBeLessThan(10 ** 15);
  });

  it("parses typed amounts in both locales", () => {
    expect(parseAmount("1.234,56", "BRL")).toBe(123456);
    expect(parseAmount("1,234.56", "USD")).toBe(123456);
    expect(parseAmount("1234.5", "BRL")).toBe(123450);
    expect(parseAmount("12,5", "BRL")).toBe(1250);
    expect(parseAmount("12", "BRL")).toBe(1200);
    expect(parseAmount("1.234", "BRL")).toBe(123400);
    expect(parseAmount("R$ 9,90", "BRL")).toBe(990);
    expect(parseAmount("500", "JPY")).toBe(500);
    expect(parseAmount("", "BRL")).toBeNull();
    expect(parseAmount("abc", "BRL")).toBeNull();
    expect(parseAmount("-5", "BRL")).toBeNull();
  });

  it("round-trips minor units through the edit input", () => {
    expect(minorToInput(123456, "BRL", "pt-BR")).toBe("1234,56");
    expect(parseAmount(minorToInput(123456, "BRL", "pt-BR"), "BRL")).toBe(123456);
    expect(minorToInput(5, "USD", "en")).toBe("0.05");
  });
});
