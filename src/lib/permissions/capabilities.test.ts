import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACTIONS, can, CAPABILITIES, capabilitiesToSql, INVITABLE_ROLES, isRole, ROLES } from "./capabilities";

const MIGRATIONS = join(__dirname, "../../../supabase/migrations");

function latestCapabilitiesBlock(): string {
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const file of files.reverse()) {
    const sql = readFileSync(join(MIGRATIONS, file), "utf8");
    const start = sql.indexOf("-- BEGIN CAPABILITIES");
    const end = sql.indexOf("-- END CAPABILITIES");
    if (start >= 0 && end > start) return sql.slice(start, end + "-- END CAPABILITIES".length);
  }
  throw new Error("no migration defines private.role_can");
}

describe("capability map", () => {
  it("owner can do everything", () => {
    for (const action of ACTIONS) expect(can("owner", action)).toBe(true);
  });

  it("viewer is read-only", () => {
    const viewerActions = ACTIONS.filter((a) => can("viewer", a));
    expect(viewerActions.sort()).toEqual(["household.leave", "household.view", "members.view"]);
  });

  it("member matches the spec", () => {
    expect(can("member", "transactions.create")).toBe(true);
    expect(can("member", "transactions.edit_own")).toBe(true);
    expect(can("member", "transactions.edit_any")).toBe(false);
    expect(can("member", "goals.contribute")).toBe(true);
    expect(can("member", "accounts.create_personal")).toBe(true);
    expect(can("member", "categories.edit")).toBe(true);
    expect(can("member", "members.invite")).toBe(false);
    expect(can("member", "household.delete")).toBe(false);
    expect(can("member", "data.export")).toBe(false);
  });

  it("non-members can do nothing", () => {
    for (const action of ACTIONS) {
      expect(can(null, action)).toBe(false);
      expect(can(undefined, action)).toBe(false);
    }
  });

  it("only lists known roles", () => {
    for (const roles of Object.values(CAPABILITIES)) for (const role of roles) expect(ROLES).toContain(role);
    expect(INVITABLE_ROLES).not.toContain("owner");
    expect(isRole("owner")).toBe(true);
    expect(isRole("admin")).toBe(false);
  });

  it("is mirrored verbatim in the latest migration (private.role_can)", () => {
    expect(latestCapabilitiesBlock()).toBe(capabilitiesToSql());
  });
});
