import { describe, expect, it } from "vitest";
import { consume, createMemoryStore, windowStartFor } from "./core";

const rule = { limit: 3, windowSeconds: 60 };

describe("rate limiter (fixed window)", () => {
  it("aligns windows to the window length", () => {
    expect(windowStartFor(new Date("2026-01-01T10:00:59.999Z"), 60).toISOString()).toBe("2026-01-01T10:00:00.000Z");
    expect(windowStartFor(new Date("2026-01-01T10:01:00.000Z"), 60).toISOString()).toBe("2026-01-01T10:01:00.000Z");
  });

  it("allows up to the limit and then blocks with retry-after", async () => {
    const store = createMemoryStore();
    const now = new Date("2026-01-01T10:00:15Z");
    expect(await consume(store, "k", rule, now)).toEqual({ allowed: true, remaining: 2 });
    expect(await consume(store, "k", rule, now)).toEqual({ allowed: true, remaining: 1 });
    expect(await consume(store, "k", rule, now)).toEqual({ allowed: true, remaining: 0 });
    expect(await consume(store, "k", rule, now)).toEqual({ allowed: false, retryAfterSeconds: 45 });
  });

  it("resets in the next window", async () => {
    const store = createMemoryStore();
    for (let i = 0; i < 4; i++) await consume(store, "k", rule, new Date("2026-01-01T10:00:10Z"));
    expect((await consume(store, "k", rule, new Date("2026-01-01T10:01:00Z"))).allowed).toBe(true);
  });

  it("keeps keys independent", async () => {
    const store = createMemoryStore();
    const now = new Date();
    for (let i = 0; i < 3; i++) await consume(store, "a", rule, now);
    expect((await consume(store, "a", rule, now)).allowed).toBe(false);
    expect((await consume(store, "b", rule, now)).allowed).toBe(true);
  });

  it("never returns a retry-after below one second", async () => {
    const store = createMemoryStore();
    const now = new Date("2026-01-01T10:00:59.900Z");
    for (let i = 0; i < 3; i++) await consume(store, "k", rule, now);
    expect(await consume(store, "k", rule, now)).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });
});
