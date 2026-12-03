import { describe, expect, it } from "vitest";
import { dueUrgency, pickDueSoon } from "./due-soon";

const rule = (key: string, dueOn: string) => ({ kind: "rule", key, dueOn });
const invoice = (key: string, dueOn: string, accountId: string, overdue = false) => ({
  kind: "invoice",
  key,
  dueOn,
  accountId,
  overdue,
});

describe("pickDueSoon", () => {
  const today = "2026-12-03";

  it("keeps overdue items and items due within the window, soonest first", () => {
    const picked = pickDueSoon(
      [rule("gym", "2026-12-10"), rule("rent", "2026-12-05"), rule("water", "2026-11-30"), rule("net", "2026-12-11")],
      today,
    );
    expect(picked.map((i) => i.key)).toEqual(["water", "rent", "gym"]);
  });

  it("always shows each card's nearest invoice, but not later ones", () => {
    const picked = pickDueSoon(
      [
        invoice("roxo-jan", "2027-01-02", "roxo"),
        invoice("roxo-feb", "2027-02-02", "roxo"),
        invoice("azul-dec", "2026-12-04", "azul"),
        invoice("azul-jan", "2027-01-04", "azul"),
        rule("rent", "2026-12-20"),
      ],
      today,
    );
    expect(picked.map((i) => i.key)).toEqual(["azul-dec", "roxo-jan"]);
  });

  it("caps the number of cards", () => {
    const many = Array.from({ length: 9 }, (_, n) => rule(`r${n}`, "2026-12-04"));
    expect(pickDueSoon(many, today, { max: 4 })).toHaveLength(4);
  });
});

describe("dueUrgency", () => {
  const today = "2026-12-03";
  it("grades by distance to today", () => {
    expect(dueUrgency("2026-12-01", today)).toBe("late");
    expect(dueUrgency("2026-12-03", today)).toBe("today");
    expect(dueUrgency("2026-12-06", today)).toBe("soon");
    expect(dueUrgency("2026-12-07", today)).toBe("later");
  });
  it("trusts the invoice's own overdue flag", () => {
    expect(dueUrgency("2026-12-05", today, true)).toBe("late");
  });
});
