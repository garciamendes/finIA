import { describe, expect, it } from "vitest";
import { dbErrorCode } from "./errors";

const pg = (message: string, code = "P0001") => ({ message, code });
const wrapped = (cause: unknown) => ({ message: "Failed query: select ...", cause });

describe("dbErrorCode", () => {
  it("maps our RAISE EXCEPTION codes, also when wrapped by Drizzle", () => {
    expect(dbErrorCode(wrapped(pg("forbidden", "42501")))).toBe("forbidden");
    expect(dbErrorCode(wrapped(pg("last_owner")))).toBe("last_owner");
    expect(dbErrorCode(pg("not_found", "P0002"))).toBe("not_found");
    expect(dbErrorCode(pg("invalid_timezone", "22023"))).toBe("invalid_input");
  });

  it("maps Postgres permission and constraint errors", () => {
    expect(dbErrorCode(pg("new row violates row-level security policy", "42501"))).toBe("forbidden");
    expect(dbErrorCode(pg('violates check constraint "x"', "23514"))).toBe("invalid_input");
  });

  it("falls back to unexpected", () => {
    expect(dbErrorCode(new Error("boom"))).toBe("unexpected");
    expect(dbErrorCode(null)).toBe("unexpected");
  });
});
