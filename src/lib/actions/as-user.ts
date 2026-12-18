import "server-only";
import { withRls } from "@/db/client";
import { dbErrorCode } from "@/db/errors";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { getCurrentUser, type CurrentUser } from "@/lib/auth/session";
import { logEvent } from "@/lib/audit/log";

export type Tx = Parameters<Parameters<typeof withRls>[1]>[0];

/** Thrown inside `asUser` to fail with a specific code (rolls back the transaction). */
export class ActionError extends Error {
  constructor(public readonly code: Parameters<typeof fail>[0]) {
    super(code);
  }
}

/**
 * Runs `fn` as the signed-in user under RLS in one transaction, mapping
 * database errors to stable action error codes.
 */
export async function asUser<T>(
  scope: string,
  fn: (tx: Tx, user: CurrentUser) => Promise<T>,
): Promise<ActionResult<T>> {
  const user = await getCurrentUser();
  if (!user) {
    await logEvent({ category: "api", action: "api.action", outcome: "denied", details: { scope } });
    return fail("unauthorized");
  }
  try {
    return ok(await withRls(user.claims, (tx) => fn(tx, user)));
  } catch (error) {
    if (error instanceof ActionError) return fail(error.code);
    const code = dbErrorCode(error);
    if (code === "unexpected") console.error(`[${scope}] action failed`, error);
    if (code === "forbidden") {
      // Blocked by RLS or a permission check: worth seeing in the audit trail.
      await logEvent({
        category: "api",
        action: "api.action",
        outcome: "denied",
        actorId: user.id,
        details: { scope },
      });
    }
    return fail(code);
  }
}
