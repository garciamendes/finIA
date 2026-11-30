import { describe, expect, it } from "vitest";
import { profileUpdateSchema } from "./schemas";

describe("profileUpdateSchema", () => {
  it("trims names and turns empty into null", () => {
    expect(profileUpdateSchema.parse({ displayName: "  Ana  " })).toEqual({ displayName: "Ana" });
    expect(profileUpdateSchema.parse({ displayName: "   " })).toEqual({ displayName: null });
  });

  it("rejects long names and unknown locales/themes", () => {
    expect(profileUpdateSchema.safeParse({ displayName: "x".repeat(81) }).success).toBe(false);
    expect(profileUpdateSchema.safeParse({ locale: "fr" }).success).toBe(false);
    expect(profileUpdateSchema.safeParse({ theme: "sepia" }).success).toBe(false);
    expect(profileUpdateSchema.parse({ locale: "pt-BR", theme: "dark" })).toEqual({ locale: "pt-BR", theme: "dark" });
  });
});
