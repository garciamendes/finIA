import { describe, expect, it } from "vitest";
import { editedAmount, pickEditTarget } from "@/features/ai/entry";
import { bearerToken, hashVoiceToken, newVoiceToken, VOICE_TOKEN_PREFIX } from "./token";
import { assistantName, DEFAULT_ASSISTANT_NAME, stripWakeName } from "./wake";

describe("assistant name", () => {
  it("defaults to the app name", () => {
    expect(assistantName(null)).toBe(DEFAULT_ASSISTANT_NAME);
    expect(assistantName("  ")).toBe(DEFAULT_ASSISTANT_NAME);
    expect(assistantName(" Júnior ")).toBe("Júnior");
  });

  it("drops the greeting and the name from the start", () => {
    expect(stripWakeName("ei Júnior, adicionar padaria com o valor de R$ 30", "Júnior")).toBe(
      "adicionar padaria com o valor de R$ 30",
    );
    expect(stripWakeName("Ei junior padaria 30", "Júnior")).toBe("padaria 30");
    expect(stripWakeName("E aí, ByeMoney: mercado 45", "ByeMoney")).toBe("mercado 45");
    // Speech recognition splits the default name.
    expect(stripWakeName("hey bye money, bakery 30", "ByeMoney")).toBe("bakery 30");
  });

  it("leaves text without the name alone", () => {
    expect(stripWakeName("padaria 30", "Júnior")).toBe("padaria 30");
    expect(stripWakeName("ei, padaria 30", "Júnior")).toBe("ei, padaria 30");
    // Only a whole word counts as the name.
    expect(stripWakeName("Juniores 30", "Júnior")).toBe("Juniores 30");
    // Saying only the name keeps it (nothing else to send).
    expect(stripWakeName("Júnior", "Júnior")).toBe("Júnior");
  });
});

describe("voice key", () => {
  it("is random, prefixed and stored only as a hash", () => {
    const a = newVoiceToken();
    const b = newVoiceToken();
    expect(a.token.startsWith(VOICE_TOKEN_PREFIX)).toBe(true);
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hashVoiceToken(a.token)).toBe(a.hash);
  });

  it("reads only well-formed bearer headers", () => {
    const { token } = newVoiceToken();
    expect(bearerToken(`Bearer ${token}`)).toBe(token);
    expect(bearerToken(`bearer  ${token} `)).toBe(token);
    expect(bearerToken(token)).toBeNull();
    expect(bearerToken("Bearer something-else")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});

describe("voice edits", () => {
  const rows = [
    { id: "1", type: "expense", description: "Mercado", amountMinor: 4500, occurredOn: "2026-12-06" },
    { id: "2", type: "expense", description: "Padaria do Zé", amountMinor: 2500, occurredOn: "2026-12-05" },
    { id: "3", type: "expense", description: "Padaria", amountMinor: 1000, occurredOn: "2026-11-30" },
    { id: "4", type: "income", description: "Padaria", amountMinor: 9900, occurredOn: "2026-12-06" },
  ];

  it("picks the latest entry of the same type with a matching description", () => {
    expect(pickEditTarget(rows, "expense", "padaria")?.id).toBe("2");
    expect(pickEditTarget(rows, "expense", "Padária do zé")?.id).toBe("2");
    expect(pickEditTarget(rows, "income", "padaria")?.id).toBe("4");
    expect(pickEditTarget(rows, "expense", "farmácia")).toBeNull();
    expect(pickEditTarget(rows, "expense", " ")).toBeNull();
  });

  it("sets or adds to the amount", () => {
    expect(editedAmount("set", 2500, 3000)).toBe(3000);
    expect(editedAmount("increase", 2500, 500)).toBe(3000);
    expect(editedAmount("increase", 99_999_999_999_99, 1)).toBeNull();
  });
});

describe("entry without AI", () => {
  it("reads short notes", async () => {
    const { parseEntryLocally } = await import("@/features/ai/local-entry");
    expect(parseEntryLocally("padaria 30")).toMatchObject({
      understood: true,
      action: "add",
      type: "expense",
      amountText: "30",
      merchant: "padaria",
    });
    expect(parseEntryLocally("adicionar padaria com o valor de R$ 30,50")).toMatchObject({
      amountText: "30,50",
      merchant: "padaria",
    });
    expect(parseEntryLocally("gastei 45 no Açougue do Zé ontem")).toMatchObject({
      amountText: "45",
      merchant: "Açougue Zé",
      daysAgo: 1,
    });
    expect(parseEntryLocally("editar padaria para 30")).toMatchObject({ action: "set", merchant: "padaria" });
    expect(parseEntryLocally("soma 5 na conta da padaria")).toMatchObject({
      action: "increase",
      amountText: "5",
      merchant: "padaria",
    });
    expect(parseEntryLocally("recebi 1.200 de freela")).toMatchObject({
      type: "income",
      amountText: "1.200",
      merchant: "freela",
    });
    expect(parseEntryLocally("add 5 to the bakery")).toMatchObject({ action: "increase", merchant: "bakery" });
    expect(parseEntryLocally("mercado 2 itens R$ 18")).toMatchObject({ amountText: "18" });
    expect(parseEntryLocally("padaria")).toMatchObject({ understood: false });
  });

  it("reads amounts dictated as words", async () => {
    const { parseEntryLocally } = await import("@/features/ai/local-entry");
    const { spokenNumbersToDigits } = await import("@/features/ai/spoken-numbers");
    expect(spokenNumbersToDigits("padaria trinta e cinco")).toBe("padaria 35");
    expect(spokenNumbersToDigits("aluguel dois mil e quinhentos")).toBe("aluguel 2500");
    expect(spokenNumbersToDigits("cento e vinte reais")).toBe("120 reais");
    expect(spokenNumbersToDigits("trinta reais e cinquenta centavos")).toBe("30,50 reais");
    expect(spokenNumbersToDigits("uma coxinha cinco reais")).toBe("uma coxinha 5 reais");
    expect(spokenNumbersToDigits("bakery thirty five dollars")).toBe("bakery 35 dollars");
    expect(spokenNumbersToDigits("Padaria e mercado")).toBe("Padaria e mercado");
    expect(parseEntryLocally("Padaria trinta.")).toMatchObject({
      understood: true,
      amountText: "30",
      merchant: "Padaria",
    });
    expect(parseEntryLocally("ei Júnior, editar padaria para quarenta")).toMatchObject({
      action: "set",
      amountText: "40",
    });
    expect(parseEntryLocally("recebi mil e duzentos de freela")).toMatchObject({
      type: "income",
      amountText: "1200",
      merchant: "freela",
    });
  });
});

describe("yes or no answers", () => {
  it("reads sim / não", async () => {
    const { readYesNo } = await import("./wake");
    expect(readYesNo("Sim")).toBe(true);
    expect(readYesNo("pode sim.")).toBe(true);
    expect(readYesNo("Yes")).toBe(true);
    expect(readYesNo("Não")).toBe(false);
    expect(readYesNo("não, obrigado")).toBe(false);
    expect(readYesNo("talvez")).toBeNull();
    expect(readYesNo(undefined)).toBeNull();
    expect(readYesNo("simples")).toBeNull();
  });
});
