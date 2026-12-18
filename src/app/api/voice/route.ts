import { NextResponse, type NextRequest } from "next/server";
import { getTranslations } from "next-intl/server";
import { runVoiceCommand } from "@/features/voice/run";
import { voiceCommandSchema } from "@/features/voice/schemas";
import { bearerToken } from "@/features/voice/token";
import { checkRateLimits, RATE_LIMITS } from "@/lib/rate-limit";
import { logEvent } from "@/lib/audit/log";

export const dynamic = "force-dynamic";

/**
 * Voice commands from outside the app, e.g. a Siri Shortcut (ADR-058):
 * `POST` with `Authorization: Bearer <key>` and `{ "text": "padaria 30" }`
 * (or the text as a plain body). Answers with one sentence to speak, as plain
 * text, always with status 200 so Shortcuts says it; `?format=json` returns
 * `{ ok, speech, entry }` with a real status code instead.
 */
export async function POST(request: NextRequest) {
  const json = request.nextUrl.searchParams.get("format") === "json";
  const reply = (speech: string, status: number, extra: Record<string, unknown> = {}) =>
    json
      ? NextResponse.json({ ok: status < 400, speech, ...extra }, { status })
      : new NextResponse(speech, { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });

  // Before the key is known, speak the phone's language.
  const locale: "en" | "pt-BR" = /^pt/i.test(request.headers.get("accept-language") ?? "pt") ? "pt-BR" : "en";
  const t = await getTranslations({ locale, namespace: "voice.speech" });
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limited = await checkRateLimits([{ key: `voice:ip:${ip}`, rule: RATE_LIMITS.voicePerIp }]);
  if (!limited.allowed) return reply(t("errors.rate_limited"), 429);

  const token = bearerToken(request.headers.get("authorization"));
  if (!token) {
    console.warn("[voice] request without a voice key");
    await logEvent({ category: "api", action: "api.voice", outcome: "denied", details: { reason: "no_key" } });
    return reply(t("invalidKey"), 401);
  }

  let body: unknown;
  try {
    const raw = await request.text();
    const isJson = (request.headers.get("content-type") ?? "").includes("json") || raw.trimStart().startsWith("{");
    body = isJson ? JSON.parse(raw) : { text: raw };
  } catch {
    body = null;
  }
  const parsed = voiceCommandSchema.safeParse(body);
  if (!parsed.success) {
    console.warn("[voice] request without text");
    return reply(t("empty"), 400);
  }

  const result = await runVoiceCommand(token, parsed.data.text, locale, parsed.data.answer);
  await logEvent({
    category: "api",
    action: "api.voice",
    outcome: result.ok ? "success" : "failure",
    targetTable: result.entry ? "transactions" : null,
    targetId: result.entry?.id ?? null,
    details: { status: result.status, entryAction: result.entry?.action ?? null, question: result.question ?? null },
  });
  return reply(result.speech, result.status, {
    ...(result.entry ? { entry: result.entry } : {}),
    ...(result.question ? { question: result.question } : {}),
  });
}
