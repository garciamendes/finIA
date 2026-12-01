/**
 * Household roles and the single capability map used by the UI, Server
 * Actions and (mirrored) by Postgres RLS via `private.role_can(role, action)`.
 *
 * Changing this map requires a new migration that redefines
 * `private.role_can` with the SQL produced by `capabilitiesToSql()`;
 * `capabilities.test.ts` fails until the latest migration matches.
 */

export const ROLES = ["owner", "member", "viewer"] as const;
export type Role = (typeof ROLES)[number];

/** Roles an invite can grant. Ownership is only transferred, never invited. */
export const INVITABLE_ROLES = ["member", "viewer"] as const satisfies readonly Role[];
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export const CAPABILITIES = {
  // Household
  "household.view": ["owner", "member", "viewer"],
  "household.update": ["owner"],
  "household.delete": ["owner"],
  "household.transfer_ownership": ["owner"],
  "household.leave": ["owner", "member", "viewer"],
  // Members & invites
  "members.view": ["owner", "member", "viewer"],
  "members.invite": ["owner"],
  "members.revoke_invite": ["owner"],
  "members.remove": ["owner"],
  "members.change_role": ["owner"],
  "audit.view": ["owner"],
  "data.export": ["owner"],
  // Finance (enforced from Phase 3 on; defined now so the map is complete)
  "accounts.manage_shared": ["owner"],
  "accounts.create_personal": ["owner", "member"],
  "categories.edit": ["owner", "member"],
  "budgets.manage": ["owner"],
  "goals.manage": ["owner"],
  "goals.contribute": ["owner", "member"],
  "transactions.create": ["owner", "member"],
  "transactions.edit_own": ["owner", "member"],
  "transactions.edit_any": ["owner"],
  "recurring.manage": ["owner", "member"],
  "settlements.record": ["owner", "member"],
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof CAPABILITIES;

export const ACTIONS = Object.keys(CAPABILITIES) as Action[];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** The one permission check. `role` is null when the user is not a member. */
export function can(role: Role | null | undefined, action: Action): boolean {
  if (!role) return false;
  return (CAPABILITIES[action] as readonly Role[]).includes(role);
}

/**
 * SQL body for `private.role_can(p_role text, p_action text)`. Deterministic
 * (sorted) so tests can compare it with the migration verbatim.
 */
export function capabilitiesToSql(): string {
  const rows = ACTIONS.flatMap((action) => (CAPABILITIES[action] as readonly Role[]).map((role) => [role, action]))
    .sort(([r1, a1], [r2, a2]) => (`${a1}:${r1}` < `${a2}:${r2}` ? -1 : 1))
    .map(([role, action]) => `    ('${role}', '${action}')`);
  return [
    "-- BEGIN CAPABILITIES (generated from src/lib/permissions/capabilities.ts; do not edit by hand)",
    "CREATE OR REPLACE FUNCTION private.role_can(p_role text, p_action text)",
    "RETURNS boolean",
    "LANGUAGE sql",
    "IMMUTABLE",
    "SET search_path = ''",
    "AS $$",
    "  SELECT EXISTS (",
    "    SELECT 1 FROM (VALUES",
    rows.join(",\n"),
    "    ) AS c(role, action)",
    "    WHERE c.role = p_role AND c.action = p_action",
    "  )",
    "$$;",
    "-- END CAPABILITIES",
  ].join("\n");
}
