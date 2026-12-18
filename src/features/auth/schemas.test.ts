import { describe, expect, it } from "vitest";
import { emailSchema, otpVerifySchema, passkeyFinishSchema, safeNextPath } from "./schemas";

describe("auth schemas", () => {
  it("normalises email and validates locale", () => {
    expect(emailSchema.parse({ email: "  Ana@Example.COM ", locale: "pt-BR" })).toEqual({
      email: "ana@example.com",
      locale: "pt-BR",
    });
    expect(emailSchema.safeParse({ email: "not-an-email", locale: "en" }).success).toBe(false);
    expect(emailSchema.safeParse({ email: "a@b.co", locale: "fr" }).success).toBe(false);
  });

  it("accepts only 6-digit codes", () => {
    expect(otpVerifySchema.safeParse({ email: "a@b.co", token: "123456" }).success).toBe(true);
    expect(otpVerifySchema.safeParse({ email: "a@b.co", token: "12345" }).success).toBe(false);
    expect(otpVerifySchema.safeParse({ email: "a@b.co", token: "12345a" }).success).toBe(false);
  });

  it("validates WebAuthn credential shape", () => {
    const credential = { id: "abc_-", rawId: "abc_-", type: "public-key", response: { clientDataJSON: "x" } };
    expect(passkeyFinishSchema.safeParse({ challengeId: "c", credential }).success).toBe(true);
    expect(
      passkeyFinishSchema.safeParse({ challengeId: "c", credential: { ...credential, type: "password" } }).success,
    ).toBe(false);
    expect(passkeyFinishSchema.safeParse({ challengeId: "c", credential: { ...credential, id: "a b" } }).success).toBe(
      false,
    );
  });

  it.each([
    ["/settings", "/settings"],
    ["/settings/security?tab=1", "/settings/security?tab=1"],
    [null, null],
    ["", null],
    ["https://evil.example", null],
    ["//evil.example", null],
    ["/\\evil.example", null],
    ["/redirect?to=https://evil.example", null],
    ["settings", null],
    ["/\t/evil.example", null],
    ["/\n/evil.example", null],
    ["/a\\..\\/evil.example", null],
  ])("safeNextPath(%s) -> %s", (input, expected) => {
    expect(safeNextPath(input)).toBe(expected);
  });
});
