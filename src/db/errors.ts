import type { ActionErrorCode } from "@/lib/action-result";

/**
 * Maps errors raised by our SQL functions (RAISE EXCEPTION '<code>') and
 * Postgres permission/RLS errors to stable action error codes.
 */
export function dbErrorCode(error: unknown): ActionErrorCode {
  const pgError = findPgError(error);
  const message = pgError?.message ?? "";
  const code = pgError?.code ?? "";
  switch (message) {
    case "forbidden":
    case "not_authenticated":
      return "forbidden";
    case "last_owner":
      return "last_owner";
    case "last_tab_item":
      return "last_tab_item";
    case "not_found":
      return "not_found";
    case "invalid_timezone":
    case "invalid_expiry":
    case "invalid_role":
    case "invalid_target":
    case "use_leave":
    case "invalid_category":
    case "invalid_parent":
    case "invalid_owner":
    case "invalid_path":
    case "immutable_field":
    case "not_a_credit_card":
    case "account_archived":
    case "category_archived":
    case "invalid_member":
    case "invalid_split":
    case "invalid_account":
    case "goal_archived":
    case "investment_archived":
    case "insufficient_goal_balance":
    case "invalid_range":
    case "invalid_tab":
      return "invalid_input";
  }
  if (code === "42501") return "forbidden"; // insufficient_privilege / RLS
  if (code === "23514" || code === "22023" || code === "23505" || code === "23503" || code === "22P02")
    return "invalid_input";
  return "unexpected";
}

function findPgError(error: unknown): { message?: string; code?: string } | null {
  let current: unknown = error;
  for (let depth = 0; current && depth < 5; depth++) {
    const candidate = current as { message?: string; code?: string; cause?: unknown };
    if (typeof candidate.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) return candidate;
    current = candidate.cause;
  }
  return null;
}
