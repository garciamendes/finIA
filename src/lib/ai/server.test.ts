import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

/**
 * The model wrapper with the SDK and the database mocked: usage is recorded,
 * outputs are validated with Zod and API failures become friendly codes.
 */

const create = vi.fn();
const parse = vi.fn();
const inserted: unknown[] = [];

vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@anthropic-ai/sdk")>();
  class FakeAnthropic {
    messages = { create, parse };
    static APIError = actual.default.APIError;
    static RateLimitError = actual.default.RateLimitError;
    static InternalServerError = actual.default.InternalServerError;
    static APIConnectionError = actual.default.APIConnectionError;
  }
  return { default: FakeAnthropic };
});

vi.mock("@/db/client", () => ({
  db: () => ({
    insert: () => ({
      values: (v: unknown) => {
        inserted.push(v);
        return { onConflictDoUpdate: async () => undefined };
      },
    }),
  }),
}));

vi.mock("@/lib/env.server", () => ({
  serverEnv: () => ({
    ANTHROPIC_API_KEY: "test",
    ANTHROPIC_MODEL: "claude-haiku-5-5",
    AI_MONTHLY_TOKEN_CAP_PER_HOUSEHOLD: 1000,
  }),
}));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: async () => null }));
vi.mock("@/features/households/queries", () => ({ getCurrentHousehold: async () => ({ current: null }) }));
vi.mock("@/lib/rate-limit", () => ({ checkRateLimits: async () => ({ allowed: true }), RATE_LIMITS: {} }));

const { AiError, aiConfigured, callModel, generate, requireAi } = await import("./server");
const Anthropic = (await import("@anthropic-ai/sdk")).default;

const ctx = {
  user: { id: "u", email: null, claims: { sub: "u" } },
  household: { id: "h", name: "Casa", currency: "BRL", timezone: "America/Sao_Paulo", role: "owner" as const },
  feature: "entry" as const,
};
const usage = { input_tokens: 120, output_tokens: 30, cache_creation_input_tokens: 0, cache_read_input_tokens: 10 };
const schema = z.object({ answer: z.string().max(10) });

beforeEach(() => {
  create.mockReset();
  parse.mockReset();
  inserted.length = 0;
});

describe("AI wrapper", () => {
  it("is configured with a key and a positive cap", () => {
    expect(aiConfigured()).toBe(true);
  });

  it("returns validated output and records the household's tokens", async () => {
    parse.mockResolvedValue({ stop_reason: "end_turn", parsed_output: { answer: "ok" }, usage });
    await expect(generate(ctx, schema, { system: "s", messages: [] })).resolves.toEqual({ answer: "ok" });
    expect(parse.mock.calls[0]![0]).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low" } });
    expect(inserted).toEqual([
      expect.objectContaining({ householdId: "h", feature: "entry", requests: 1, inputTokens: 130, outputTokens: 30 }),
    ]);
  });

  it("rejects output that fails the schema, refusals and truncation", async () => {
    parse.mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: { answer: "far too long" }, usage });
    await expect(generate(ctx, schema, { system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_failed" });
    parse.mockResolvedValueOnce({ stop_reason: "refusal", parsed_output: null, usage });
    await expect(generate(ctx, schema, { system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_failed" });
    create.mockResolvedValueOnce({ stop_reason: "max_tokens", content: [], usage });
    await expect(callModel(ctx, { system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_failed" });
    // Usage is recorded even when the answer is unusable.
    expect(inserted).toHaveLength(3);
  });

  it("maps outages and rate limits to ai_unavailable", async () => {
    create.mockRejectedValueOnce(new Anthropic.APIConnectionError({ message: "down" }));
    await expect(callModel(ctx, { system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_unavailable" });
    create.mockRejectedValueOnce(
      new Anthropic.InternalServerError(529, { type: "overloaded" }, "overloaded", new Headers()),
    );
    await expect(callModel(ctx, { system: "s", messages: [] })).rejects.toMatchObject({ code: "ai_unavailable" });
    create.mockRejectedValueOnce(new Anthropic.APIError(400, { type: "invalid" }, "bad", new Headers()));
    await expect(callModel(ctx, { system: "s", messages: [] })).rejects.toBeInstanceOf(AiError);
    expect(inserted).toHaveLength(0);
  });

  it("needs a signed-in user before anything else", async () => {
    await expect(requireAi("chat")).resolves.toEqual({ ok: false, error: "unauthorized" });
  });
});
