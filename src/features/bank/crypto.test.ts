import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({
  serverEnv: () => ({ BANK_SYNC_KEY: Buffer.alloc(32, 7).toString("base64") }),
}));

const { decryptSecret, encryptSecret } = await import("./crypto");

describe("bank secret encryption", () => {
  it("round-trips and never stores the plain text", () => {
    const stored = encryptSecret("s3cr3t-value");
    expect(stored).not.toContain("s3cr3t");
    expect(stored.startsWith("v1.")).toBe(true);
    expect(decryptSecret(stored)).toBe("s3cr3t-value");
  });
  it("uses a fresh IV each time", () => {
    expect(encryptSecret("x")).not.toBe(encryptSecret("x"));
  });
  it("returns null for tampered values", () => {
    const [v, iv, tag, data] = encryptSecret("hello").split(".");
    const flipped = Buffer.from(data!, "base64url");
    flipped[0]! ^= 1;
    expect(decryptSecret([v, iv, tag, flipped.toString("base64url")].join("."))).toBeNull();
    expect(decryptSecret("garbage")).toBeNull();
  });
});
