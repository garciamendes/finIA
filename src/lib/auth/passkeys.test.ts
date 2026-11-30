import { describe, expect, it, vi } from "vitest";
import {
  deletePasskey,
  finishPasskeyLogin,
  finishPasskeyRegistration,
  listPasskeys,
  mapPasskeyError,
  startPasskeyLogin,
} from "./passkeys";

function fakeClient(passkey: Record<string, unknown>) {
  return { auth: { passkey } } as never;
}

describe("passkey adapter", () => {
  it("maps Supabase errors to stable action codes", () => {
    expect(mapPasskeyError({ code: "webauthn_challenge_expired" })).toBe("passkey_challenge_expired");
    expect(mapPasskeyError({ name: "AuthSessionMissingError" })).toBe("unauthorized");
    expect(mapPasskeyError({ code: "over_request_rate_limit" })).toBe("rate_limited");
    expect(mapPasskeyError({ code: "webauthn_verification_failed" })).toBe("passkey_failed");
    expect(mapPasskeyError(null)).toBe("passkey_failed");
  });

  it("normalises the login challenge", async () => {
    const client = fakeClient({
      startAuthentication: vi.fn().mockResolvedValue({
        data: { challenge_id: "c1", options: { challenge: "abc" }, expires_at: 123 },
        error: null,
      }),
    });
    expect(await startPasskeyLogin(client)).toEqual({
      ok: true,
      data: { challengeId: "c1", options: { challenge: "abc" }, expiresAt: 123 },
    });
  });

  it("fails login when no session is returned", async () => {
    const client = fakeClient({
      verifyAuthentication: vi.fn().mockResolvedValue({ data: { session: null, user: null }, error: null }),
    });
    expect(await finishPasskeyLogin(client, "c1", {})).toEqual({ ok: false, error: "passkey_failed" });
  });

  it("returns the user id on successful login", async () => {
    const verifyAuthentication = vi.fn().mockResolvedValue({
      data: { session: { access_token: "t" }, user: { id: "u1" } },
      error: null,
    });
    const client = fakeClient({ verifyAuthentication });
    expect(await finishPasskeyLogin(client, "c1", { id: "x" })).toEqual({ ok: true, data: { userId: "u1" } });
    expect(verifyAuthentication).toHaveBeenCalledWith({ challengeId: "c1", credential: { id: "x" } });
  });

  it("names the passkey after registration without failing on rename errors", async () => {
    const update = vi.fn().mockResolvedValue({ data: null, error: { code: "boom" } });
    const client = fakeClient({
      verifyRegistration: vi.fn().mockResolvedValue({ data: { id: "p1", created_at: "now" }, error: null }),
      update,
    });
    expect(await finishPasskeyRegistration(client, "c1", {}, "iPhone")).toEqual({ ok: true, data: { id: "p1" } });
    expect(update).toHaveBeenCalledWith({ passkeyId: "p1", friendlyName: "iPhone" });
  });

  it("maps the passkey list", async () => {
    const client = fakeClient({
      list: vi.fn().mockResolvedValue({
        data: [
          { id: "p1", friendly_name: "iPhone", created_at: "2026-01-01", last_used_at: "2026-02-01" },
          { id: "p2", created_at: "2026-01-02" },
        ],
        error: null,
      }),
    });
    expect(await listPasskeys(client)).toEqual({
      ok: true,
      data: [
        { id: "p1", name: "iPhone", createdAt: "2026-01-01", lastUsedAt: "2026-02-01" },
        { id: "p2", name: null, createdAt: "2026-01-02", lastUsedAt: null },
      ],
    });
  });

  it("propagates delete errors", async () => {
    const client = fakeClient({
      delete: vi.fn().mockResolvedValue({ data: null, error: { code: "session_not_found" } }),
    });
    expect(await deletePasskey(client, "p1")).toEqual({ ok: false, error: "unauthorized" });
  });
});
