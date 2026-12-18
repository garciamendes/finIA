import "server-only";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getTranslations } from "next-intl/server";
import { db, withRls, type JwtClaims } from "@/db/client";
import { profiles, transactions, voiceTokens } from "@/db/schema";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { entryAccess, readEntry } from "@/features/ai/entry-server";
import { budgetAlertFor } from "@/features/budgets/alerts";
import { learnCategory } from "@/features/import/learn";
import { notifyBudgetAlert } from "@/features/notifications/events";
import { lastUsedAccountId } from "@/features/transactions/queries";
import type { ActionErrorCode } from "@/lib/action-result";
import { ActionError } from "@/lib/actions/as-user";
import type { CurrentUser } from "@/lib/auth/session";
import { formatMoney } from "@/lib/money";
import { applyAmountEdit } from "./apply";
import { hashVoiceToken } from "./token";
import { assistantName, readYesNo, stripWakeName } from "./wake";
import { logEvent } from "@/lib/audit/log";

export type VoiceResult = {
  ok: boolean;
  /** Short sentence for Siri to say (or the app to show). */
  speech: string;
  /** HTTP status for JSON callers. */
  status: number;
  /** Set when the reply is a question: send the same text again with `answer` ("sim"/"não"). */
  question?: "convert_to_tab";
  entry?: { id: string; action: "add" | "set" | "increase"; amountMinor: number; description: string };
};

type KeyOwner = { userId: string; householdId: string; locale: "en" | "pt-BR"; assistantName: string | null };

/** Finds the member behind a voice key. Runs without RLS: the key is the credential. */
async function keyOwner(token: string): Promise<KeyOwner | null> {
  const [row] = await db()
    .select({
      id: voiceTokens.id,
      userId: voiceTokens.userId,
      householdId: voiceTokens.householdId,
      locale: profiles.locale,
      assistantName: profiles.assistantName,
    })
    .from(voiceTokens)
    .innerJoin(profiles, eq(profiles.id, voiceTokens.userId))
    .where(eq(voiceTokens.tokenHash, hashVoiceToken(token)))
    .limit(1);
  if (!row) return null;
  await logEvent({
    category: "api",
    action: "api.voice_key.used",
    actorId: row.userId,
    householdId: row.householdId,
    targetTable: "voice_tokens",
    targetId: row.id,
  });
  await db().update(voiceTokens).set({ lastUsedAt: new Date() }).where(eq(voiceTokens.id, row.id));
  return row;
}

/**
 * The claims a voice key acts with. The key can only be created from a fully
 * signed-in session (two-step verification included), so it counts as aal2,
 * like a passkey (ADR-058). RLS still applies to everything it does.
 */
function keyClaims(userId: string): JwtClaims {
  return { sub: userId, role: "authenticated", aal: "aal2", amr: [{ method: "voice_key" }] };
}

type SpokenError =
  | "unauthorized"
  | "forbidden"
  | "rate_limited"
  | "ai_disabled"
  | "ai_limit"
  | "ai_unavailable"
  | "ai_failed"
  | "not_found"
  | "tab_paid"
  | "invalid_input";

const STATUS: Record<SpokenError, number> & Partial<Record<ActionErrorCode, number>> = {
  unauthorized: 401,
  forbidden: 403,
  rate_limited: 429,
  ai_disabled: 403,
  ai_limit: 429,
  ai_unavailable: 503,
  ai_failed: 422,
  not_found: 409,
  tab_paid: 409,
  invalid_input: 422,
};

/** Runs "padaria 30" / "editar padaria para 30" for the owner of `token`. */
export async function runVoiceCommand(
  token: string,
  rawText: string,
  fallbackLocale: "en" | "pt-BR",
  /** The answer to the question the last reply asked, if any ("sim" / "não"). */
  answer?: string,
): Promise<VoiceResult> {
  const owner = await keyOwner(token);
  if (!owner) {
    // Logged (without the text) so a failing Siri Shortcut can be traced in the runtime logs.
    console.warn("[voice] unknown or revoked key");
    await logEvent({
      category: "api",
      action: "api.voice_key.used",
      outcome: "denied",
      details: { reason: "unknown_key" },
    });
    const t = await getTranslations({ locale: fallbackLocale, namespace: "voice.speech" });
    return { ok: false, status: 401, speech: t("invalidKey") };
  }
  const t = await getTranslations({ locale: owner.locale, namespace: "voice.speech" });
  const failWith = (code: ActionErrorCode): VoiceResult => {
    console.warn(`[voice] command not done: ${code}`);
    return {
      ok: false,
      status: (STATUS as Partial<Record<ActionErrorCode, number>>)[code] ?? 500,
      speech: t(`errors.${code in STATUS ? (code as SpokenError) : "unexpected"}`),
    };
  };

  const user: CurrentUser = { id: owner.userId, email: null, claims: keyClaims(owner.userId) };
  // Without AI (off, not configured or over the cap) short phrases are still read (ADR-058).
  const access = await entryAccess({ user, householdId: owner.householdId });
  if (!access.ok) return failWith(access.error);
  const { ctx } = access;
  const text = stripWakeName(rawText, assistantName(owner.assistantName));
  if (text.length < 2) return failWith("ai_failed");

  const proposed = await readEntry(access, text, owner.locale);
  if (!proposed.ok) return failWith(proposed.error);
  const command = proposed.data;
  const money = (minor: number) => formatMoney(minor, ctx.household.currency, owner.locale);

  try {
    if (command.edit) {
      const edit = command.edit;
      if (edit.tab?.convert) {
        // This month's "Padaria" is not a running tab yet: it only becomes one if the user says so.
        const yes = readYesNo(answer);
        const facts = {
          description: edit.description,
          current: money(edit.fromMinor),
          amount: money(edit.toMinor - edit.fromMinor),
        };
        if (yes === null) return { ok: false, status: 409, question: "convert_to_tab", speech: t("askTab", facts) };
        if (!yes) return { ok: false, status: 409, speech: t("tabDeclined", facts) };
      }
      await withRls(user.claims, (tx) =>
        applyAmountEdit(tx, { ...edit, purchaseOn: edit.tab?.purchaseOn, convert: edit.tab?.convert }),
      );
      revalidatePath("/", "layout");
      return {
        ok: true,
        status: 200,
        speech: edit.tab
          ? t("tabAdded", {
              description: edit.description,
              amount: money(edit.toMinor - edit.fromMinor),
              total: money(edit.toMinor),
            })
          : t("edited", { description: edit.description, from: money(edit.fromMinor), to: money(edit.toMinor) }),
        entry: {
          id: edit.transactionId,
          action: command.action,
          amountMinor: edit.toMinor,
          description: edit.description,
        },
      };
    }

    const accounts = usableAccounts(await listAccounts(user.claims, ctx.household.id), user.id);
    const last = await lastUsedAccountId(user.claims, ctx.household.id);
    const accountId = command.accountId ?? accounts.find((a) => a.id === last)?.id ?? accounts[0]?.id;
    if (!accountId) return { ok: false, status: 409, speech: t("noAccount") };

    const values = {
      id: randomUUID(),
      householdId: ctx.household.id,
      type: command.type,
      amountMinor: command.amountMinor,
      accountId,
      categoryId: command.categoryId,
      occurredOn: command.occurredOn,
      description: command.description || null,
      isPrivate: false,
    };
    const alert = await withRls(user.claims, async (tx) => {
      await tx.insert(transactions).values(values);
      await learnCategory(tx, values);
      return values.type === "expense"
        ? budgetAlertFor(tx, values.householdId, values.categoryId, values.occurredOn, values.amountMinor)
        : null;
    });
    revalidatePath("/", "layout");
    if (alert) after(() => notifyBudgetAlert(values.householdId, user.id, values.occurredOn, alert));
    return {
      ok: true,
      status: 200,
      speech: t(command.type === "income" ? "addedIncome" : "added", {
        description: command.description || t("noDescription"),
        amount: money(command.amountMinor),
      }),
      entry: { id: values.id, action: "add", amountMinor: values.amountMinor, description: command.description },
    };
  } catch (error) {
    if (error instanceof ActionError) return failWith(error.code);
    console.error("[voice] command failed", error);
    return failWith("unexpected");
  }
}
