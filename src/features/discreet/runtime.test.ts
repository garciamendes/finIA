// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { formatMoney } from "@/lib/money";
import { CURRENCIES } from "@/features/households/schemas";
import { compactMoney } from "@/components/charts/scale";
import { amountPattern, DISCREET_KEY, discreetScript } from "./runtime";

function symbolsFor(locale: string) {
  return CURRENCIES.flatMap((currency) =>
    (["symbol", "narrowSymbol"] as const).map(
      (currencyDisplay) =>
        new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay })
          .formatToParts(1)
          .find((p) => p.type === "currency")!.value,
    ),
  );
}

function matches(locale: string, text: string) {
  return [...text.matchAll(new RegExp(amountPattern(symbolsFor(locale)), "gu"))].map((m) => m[0]);
}

describe("amountPattern", () => {
  it.each(["pt-BR", "en"])("matches every formatted amount in %s", (locale) => {
    for (const currency of CURRENCIES) {
      for (const minor of [0, 5, 123456, -98765432, 100000000]) {
        const formatted = formatMoney(minor, currency, locale);
        expect(matches(locale, `Total ${formatted} hoje`)).toEqual([formatted]);
      }
    }
  });

  it("matches compact chart ticks whole", () => {
    expect(matches("pt-BR", compactMoney(250000, "BRL", "pt-BR", 2))).toEqual([
      compactMoney(250000, "BRL", "pt-BR", 2),
    ]);
    expect(matches("en", compactMoney(1500000, "USD", "en", 2))).toEqual([compactMoney(1500000, "USD", "en", 2)]);
  });

  it("finds amounts inside sentences and leaves plain numbers alone", () => {
    const a = formatMoney(123456, "BRL", "pt-BR");
    const b = formatMoney(5000, "BRL", "pt-BR");
    expect(matches("pt-BR", `Você guardou ${a} de ${b} em 3 meses (12%)`)).toEqual([a, b]);
    expect(matches("pt-BR", "Vence dia 10 · 3 de 12 parcelas")).toEqual([]);
  });
});

describe("discreetRuntime", () => {
  afterEach(() => {
    localStorage.clear();
    delete (window as { __bmDiscreet?: unknown }).__bmDiscreet;
    document.documentElement.removeAttribute("data-discreet");
    document.body.innerHTML = "";
  });

  function install() {
    document.documentElement.lang = "pt-BR";
    new Function(discreetScript(CURRENCIES))();
    return (window as unknown as { __bmDiscreet: { set: (on: boolean) => void; on: () => boolean } }).__bmDiscreet;
  }

  it("marks amounts (fallback without the Highlight API) and remembers the choice", async () => {
    document.body.innerHTML = `<p id="a">${formatMoney(1990, "BRL", "pt-BR")}</p><p id="b">3 itens</p><p data-discreet-ignore><span id="c">${formatMoney(1, "BRL", "pt-BR")}</span></p>`;
    const api = install();
    expect(api.on()).toBe(false);
    api.set(true);
    expect(localStorage.getItem(DISCREET_KEY)).toBe("1");
    expect(document.documentElement.hasAttribute("data-discreet")).toBe(true);
    expect(document.getElementById("a")!.hasAttribute("data-money")).toBe(true);
    expect(document.getElementById("b")!.hasAttribute("data-money")).toBe(false);
    expect(document.getElementById("c")!.hasAttribute("data-money")).toBe(false);

    // New content is picked up as it arrives.
    const late = document.createElement("span");
    late.textContent = formatMoney(42, "BRL", "pt-BR");
    document.body.append(late);
    await Promise.resolve();
    expect(late.hasAttribute("data-money")).toBe(true);

    api.set(false);
    expect(localStorage.getItem(DISCREET_KEY)).toBeNull();
    expect(document.querySelectorAll("[data-money]")).toHaveLength(0);
  });

  it("turns itself on when the device remembered it", () => {
    localStorage.setItem(DISCREET_KEY, "1");
    document.body.innerHTML = `<p id="a">${formatMoney(1990, "BRL", "pt-BR")}</p>`;
    install();
    expect(document.documentElement.hasAttribute("data-discreet")).toBe(true);
    expect(document.getElementById("a")!.hasAttribute("data-money")).toBe(true);
  });
});
