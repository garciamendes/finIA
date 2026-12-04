import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db/client", () => ({ db: () => ({}) }));

const { secondStepRequired, openedWithPasskey } = await import("./mfa");

const base = { sub: "u1", role: "authenticated" };

describe("second step rule", () => {
  it("is never required without an authenticator app", () => {
    expect(secondStepRequired({ ...base, aal: "aal1", amr: [{ method: "otp" }] }, false)).toBe(false);
  });

  it("is required for an email-code session when the app is set up", () => {
    expect(secondStepRequired({ ...base, aal: "aal1", amr: [{ method: "otp" }] }, true)).toBe(true);
  });

  it("is satisfied by an AAL2 session", () => {
    expect(secondStepRequired({ ...base, aal: "aal2", amr: [{ method: "totp" }, { method: "otp" }] }, true)).toBe(
      false,
    );
  });

  it("skips passkey sessions", () => {
    const claims = { ...base, aal: "aal1", amr: [{ method: "passkey" }] };
    expect(openedWithPasskey(claims)).toBe(true);
    expect(secondStepRequired(claims, true)).toBe(false);
  });

  it("treats missing claims as AAL1", () => {
    expect(secondStepRequired(base, true)).toBe(true);
  });
});
