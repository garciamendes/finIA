import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { and, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db/client";
import { aiUsage, profiles } from "@/db/schema";
import { getCurrentHousehold, type HouseholdSummary } from "@/features/households/queries";
import type { ActionErrorCode } from "@/lib/action-result";
import { getCurrentUser, type CurrentUser } from "@/lib/auth/session";
import { serverEnv } from "@/lib/env.server";
import { can, type Action } from "@/lib/permissions/capabilities";
import { checkRateLimits, RATE_LIMITS } from "@/lib/rate-limit";
import { usageMonth, usageState, type AiFeature, type UsageState } from "./usage";

/**
 * Everything that talks to the Anthropic API lives here: configuration, the
 * per-user switch, the per-household monthly cap, usage logging and error
 * mapping. Features call `requireAi` first and then `generate` (structured
 * output validated with Zod) or `callModel` (tool loops).
 */

export type AiStatus = "unconfigured" | "off" | "limit" | "ready";

export function aiConfigured(): boolean {
  const env = serverEnv();
  return Boolean(env.ANTHROPIC_API_KEY) && env.AI_MONTHLY_TOKEN_CAP_PER_HOUSEHOLD > 0;
}

let client: Anthropic | undefined;

function anthropic(): Anthropic {
  const env = serverEnv();
  // Only the API key authenticates (never an ambient ANTHROPIC_AUTH_TOKEN); ANTHROPIC_BASE_URL lets e2e use a stub.
  client ??= new Anthropic({
    apiKey: env.ANTHROPIC_API_KEY,
    authToken: null,
    baseURL: env.ANTHROPIC_BASE_URL,
    timeout: 45_000,
    maxRetries: 1,
  });
  return client;
}

export async function householdUsage(householdId: string): Promise<UsageState> {
  const [row] = await db()
    .select({ total: sql<string | null>`sum(${aiUsage.inputTokens} + ${aiUsage.outputTokens})` })
    .from(aiUsage)
    .where(and(eq(aiUsage.householdId, householdId), eq(aiUsage.month, usageMonth())));
  return usageState(Number(row?.total ?? 0), serverEnv().AI_MONTHLY_TOKEN_CAP_PER_HOUSEHOLD);
}

async function aiEnabledFor(userId: string): Promise<boolean> {
  const [row] = await db().select({ on: profiles.aiEnabled }).from(profiles).where(eq(profiles.id, userId)).limit(1);
  return row?.on ?? false;
}

/** What the UI should show for this user and household. */
export async function aiStatus(
  user: CurrentUser,
  householdId: string,
): Promise<{ status: AiStatus; usage: UsageState | null }> {
  if (!aiConfigured()) return { status: "unconfigured", usage: null };
  const [enabled, usage] = await Promise.all([aiEnabledFor(user.id), householdUsage(householdId)]);
  if (!enabled) return { status: "off", usage };
  return { status: usage.exhausted ? "limit" : "ready", usage };
}

export type AiContext = {
  user: CurrentUser;
  household: HouseholdSummary;
  feature: AiFeature;
};

export class AiError extends Error {
  constructor(public readonly code: ActionErrorCode) {
    super(code);
  }
}

/**
 * Checks, in order: AI configured, signed in, a current household, the
 * capability, the user's switch, the rate limit and the monthly cap.
 */
export async function requireAi(
  feature: AiFeature,
  capability: Action = "household.view",
  /** A caller authenticated another way (voice key, ADR-058) and the household it is bound to. */
  as?: { user: CurrentUser; householdId: string },
): Promise<{ ok: true; ctx: AiContext } | { ok: false; error: ActionErrorCode; retryAfterSeconds?: number }> {
  if (!aiConfigured()) return { ok: false, error: "ai_unavailable" };
  const user = as?.user ?? (await getCurrentUser());
  if (!user) return { ok: false, error: "unauthorized" };
  const { current: selected, all } = await getCurrentHousehold(user);
  const current = as ? (all.find((h) => h.id === as.householdId) ?? null) : selected;
  if (!current) return { ok: false, error: "forbidden" };
  if (!can(current.role, capability)) return { ok: false, error: "forbidden" };
  if (!(await aiEnabledFor(user.id))) return { ok: false, error: "ai_disabled" };
  const limited = await checkRateLimits([
    { key: `ai:min:${user.id}`, rule: RATE_LIMITS.aiPerUserMinute },
    { key: `ai:hour:${user.id}`, rule: RATE_LIMITS.aiPerUserHour },
  ]);
  if (!limited.allowed) return { ok: false, error: "rate_limited", retryAfterSeconds: limited.retryAfterSeconds };
  if ((await householdUsage(current.id)).exhausted) return { ok: false, error: "ai_limit" };
  return { ok: true, ctx: { user, household: current, feature } };
}

async function recordUsage(householdId: string, feature: AiFeature, usage: Anthropic.Usage | undefined) {
  if (!usage) return;
  const input =
    (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
  const output = usage.output_tokens ?? 0;
  try {
    await db()
      .insert(aiUsage)
      .values({ householdId, month: usageMonth(), feature, requests: 1, inputTokens: input, outputTokens: output })
      .onConflictDoUpdate({
        target: [aiUsage.householdId, aiUsage.month, aiUsage.feature],
        set: {
          requests: sql`${aiUsage.requests} + 1`,
          inputTokens: sql`${aiUsage.inputTokens} + ${input}`,
          outputTokens: sql`${aiUsage.outputTokens} + ${output}`,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error("[ai] could not record usage", error);
  }
}

function mapError(error: unknown): AiError {
  if (error instanceof AiError) return error;
  if (error instanceof Anthropic.RateLimitError || error instanceof Anthropic.InternalServerError)
    return new AiError("ai_unavailable");
  if (error instanceof Anthropic.APIConnectionError) return new AiError("ai_unavailable");
  if (error instanceof Anthropic.APIError) {
    console.error(`[ai] API error ${error.status}`, error.message);
    return new AiError((error.status ?? 500) >= 500 ? "ai_unavailable" : "ai_failed");
  }
  console.error("[ai] unexpected error", error);
  return new AiError("ai_failed");
}

type BaseParams = {
  system: string;
  messages: Anthropic.MessageParam[];
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
};

/** One request; usage is always recorded. Throws AiError. */
export async function callModel(
  ctx: AiContext,
  params: BaseParams & { tools?: Anthropic.Tool[] },
): Promise<Anthropic.Message> {
  try {
    const response = await anthropic().messages.create({
      model: serverEnv().ANTHROPIC_MODEL,
      max_tokens: params.maxTokens ?? 2048,
      system: params.system,
      messages: params.messages,
      tools: params.tools,
      output_config: { effort: params.effort ?? "low" },
    });
    await recordUsage(ctx.household.id, ctx.feature, response.usage);
    if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") throw new AiError("ai_failed");
    return response;
  } catch (error) {
    throw mapError(error);
  }
}

/**
 * One request whose answer must match `schema` (JSON structured output). The
 * result is parsed again with the same schema, so refinements apply too.
 */
export async function generate<S extends z.ZodType>(
  ctx: AiContext,
  schema: S,
  params: BaseParams,
): Promise<z.infer<S>> {
  try {
    const response = await anthropic().messages.parse({
      model: serverEnv().ANTHROPIC_MODEL,
      max_tokens: params.maxTokens ?? 2048,
      system: params.system,
      messages: params.messages,
      output_config: { effort: params.effort ?? "low", format: zodOutputFormat(schema) },
    });
    await recordUsage(ctx.household.id, ctx.feature, response.usage);
    if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") throw new AiError("ai_failed");
    const checked = schema.safeParse(response.parsed_output);
    if (!checked.success) throw new AiError("ai_failed");
    return checked.data;
  } catch (error) {
    throw mapError(error);
  }
}

/** Runs `fn` and turns AiError into an action failure. */
export async function withAi<T>(
  fn: () => Promise<T>,
): Promise<{ ok: true; data: T } | { ok: false; error: ActionErrorCode }> {
  try {
    return { ok: true, data: await fn() };
  } catch (error) {
    return { ok: false, error: mapError(error).code };
  }
}
