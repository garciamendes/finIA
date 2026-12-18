import { describe, expect, it } from "vitest";
import { maskEmail, maskIp, redact, SENSITIVE } from "./redact";

describe("redact", () => {
  it("masks secret and personal fields and lists them", () => {
    const { details, sensitiveFields } = redact({
      email: "ana@example.com",
      amountMinor: 1234,
      description: "Padaria",
      token: "bmv_abc",
      reason: "otp_expired",
      rows: 3,
    });
    expect(details).toEqual({
      email: SENSITIVE,
      amountMinor: SENSITIVE,
      description: SENSITIVE,
      token: SENSITIVE,
      reason: "otp_expired",
      rows: 3,
    });
    expect(sensitiveFields.sort()).toEqual(["amountMinor", "description", "email", "token"]);
  });

  it("walks nested objects with dotted names", () => {
    const { details, sensitiveFields } = redact({ entry: { id: "6f1c2c8e-1d2b-4c3a-9e8f-0a1b2c3d4e5f", name: "x" } });
    expect(details).toEqual({ entry: { id: "6f1c2c8e-1d2b-4c3a-9e8f-0a1b2c3d4e5f", name: SENSITIVE } });
    expect(sensitiveFields).toEqual(["entry.name"]);
  });

  it("masks extra fields on request and long free text", () => {
    const { details, sensitiveFields } = redact({ from: "2026-12-01", note2: "a".repeat(80) }, ["from"]);
    expect(details).toEqual({ from: SENSITIVE, note2: SENSITIVE });
    expect(sensitiveFields).toEqual(["from", "note2"]);
  });

  it("keeps nulls and plain values", () => {
    expect(redact({ to: null, ok: true, status: 200 })).toEqual({
      details: { to: null, ok: true, status: 200 },
      sensitiveFields: [],
    });
  });
});

describe("maskEmail / maskIp", () => {
  it("never returns the full address", () => {
    expect(maskEmail("matheus@gmail.com")).toBe("m•••@gmail.com");
    expect(maskEmail(null)).toBeNull();
  });
  it("keeps only the network part of an IP", () => {
    expect(maskIp("177.12.34.56")).toBe("177.12.x.x");
    expect(maskIp("2804:14c:5b:1::abcd")).toBe("2804:14c:5b::x");
    expect(maskIp("unknown")).toBeNull();
  });
});
