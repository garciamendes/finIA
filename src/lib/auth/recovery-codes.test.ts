import { describe, expect, it } from "vitest";
import {
  generateRecoveryCode,
  generateRecoveryCodes,
  hashRecoveryCode,
  isRecoveryCodeShape,
  normalizeRecoveryCode,
  RECOVERY_CODE_COUNT,
} from "./recovery-codes";

describe("recovery codes", () => {
  it("generates readable, unique codes", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(RECOVERY_CODE_COUNT);
    expect(new Set(codes).size).toBe(RECOVERY_CODE_COUNT);
    for (const code of codes) expect(code).toMatch(/^[2-9a-z]{5}-[2-9a-z]{5}$/);
    expect(generateRecoveryCode()).not.toMatch(/[01ilou]/);
  });

  it("normalizes case, spaces and dashes before hashing", () => {
    expect(normalizeRecoveryCode(" K7M2Q - X9VBH ")).toBe("k7m2qx9vbh");
    expect(hashRecoveryCode("K7M2Q X9VBH")).toBe(hashRecoveryCode("k7m2q-x9vbh"));
    expect(hashRecoveryCode("k7m2q-x9vbh")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("checks the shape", () => {
    expect(isRecoveryCodeShape("k7m2q-x9vbh")).toBe(true);
    expect(isRecoveryCodeShape("123456")).toBe(false);
    expect(isRecoveryCodeShape("k7m2q-x9vb0")).toBe(false);
  });
});
