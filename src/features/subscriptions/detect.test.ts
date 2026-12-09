import { describe, expect, it } from "vitest";
import { chargeKey, detectSubscriptions, recentIncrease, subscriptionTotals, type Charge } from "./detect";

const charge = (occurredOn: string, amountMinor: number, description: string | null, extra: Partial<Charge> = {}) =>
  ({ occurredOn, amountMinor, description, ruleId: null, monthlyRule: false, meta: null, ...extra }) as Charge<null>;

const TODAY = "2026-12-06";

describe("chargeKey", () => {
  it("groups by merchant, ignoring bank noise and numbers", () => {
    expect(chargeKey({ description: "COMPRA CARTAO NETFLIX.COM 12/11", ruleId: null })).toBe("netflix com");
    expect(chargeKey({ description: "Netflix.com", ruleId: null })).toBe("netflix com");
  });
  it("falls back to the recurring rule, else nothing", () => {
    expect(chargeKey({ description: null, ruleId: "r1" })).toBe("rule:r1");
    expect(chargeKey({ description: "  ", ruleId: null })).toBeNull();
  });
});

describe("detectSubscriptions", () => {
  it("finds a monthly charge at a steady price", () => {
    const [sub, ...rest] = detectSubscriptions(
      [
        charge("2026-09-10", 5590, "Netflix"),
        charge("2026-10-10", 5590, "Netflix"),
        charge("2026-11-10", 5590, "Netflix"),
      ],
      TODAY,
    );
    expect(rest).toHaveLength(0);
    expect(sub).toMatchObject({
      key: "netflix",
      name: "Netflix",
      amountMinor: 5590,
      chargeCount: 3,
      active: true,
      nextChargeOn: "2026-12-10",
      increase: null,
    });
    expect(sub!.history.map((h) => h.on)).toEqual(["2026-11-10", "2026-10-10", "2026-09-10"]);
  });

  it("needs three charges, or two from a monthly recurring rule", () => {
    const two = [charge("2026-10-05", 2190, "Spotify"), charge("2026-11-05", 2190, "Spotify")];
    expect(detectSubscriptions(two, TODAY)).toHaveLength(0);
    const ruled = two.map((c) => ({ ...c, ruleId: "r1", monthlyRule: true }));
    expect(detectSubscriptions(ruled, TODAY)).toHaveLength(1);
  });

  it("lists a charge from a rule marked as a subscription right away", () => {
    const first = charge("2026-12-01", 3990, "Academia", { ruleId: "r2", monthlyRule: true, subscriptionRule: true });
    const [sub] = detectSubscriptions([first], TODAY);
    expect(sub).toMatchObject({ key: "academia", chargeCount: 1, nextChargeOn: "2027-01-01", active: true });
    // Without the mark, one charge is not enough.
    expect(detectSubscriptions([{ ...first, subscriptionRule: false }], TODAY)).toHaveLength(0);
  });

  it("reports a price increase and keeps the new price", () => {
    const [sub] = detectSubscriptions(
      [
        charge("2026-08-03", 2190, "Spotify"),
        charge("2026-09-03", 2190, "Spotify"),
        charge("2026-10-03", 2190, "Spotify"),
        charge("2026-11-03", 2390, "Spotify"),
      ],
      TODAY,
    );
    expect(sub!.amountMinor).toBe(2390);
    expect(sub!.increase).toEqual({ fromMinor: 2190, toMinor: 2390, on: "2026-11-03", percent: 9 });
    expect(recentIncrease(sub!, TODAY, 60)).not.toBeNull();
    expect(recentIncrease(sub!, "2027-02-01", 60)).toBeNull();
  });

  it("ignores small moves of foreign currency charges", () => {
    const [sub] = detectSubscriptions(
      [
        charge("2026-09-20", 10450, "OpenAI ChatGPT"),
        charge("2026-10-20", 10710, "OpenAI ChatGPT"),
        charge("2026-11-20", 10530, "OpenAI ChatGPT"),
      ],
      TODAY,
    );
    expect(sub).toBeDefined();
    expect(sub!.increase).toBeNull();
  });

  it("skips places visited monthly at varying amounts", () => {
    const market = [
      charge("2026-09-02", 41230, "Supermercado Dia"),
      charge("2026-10-01", 38870, "Supermercado Dia"),
      charge("2026-11-03", 45510, "Supermercado Dia"),
    ];
    expect(detectSubscriptions(market, TODAY)).toHaveLength(0);
  });

  it("skips frequent expenses (more than once a month)", () => {
    const rides = ["2026-11-01", "2026-11-03", "2026-11-20", "2026-12-01"].map((d) => charge(d, 1890, "Uber"));
    expect(detectSubscriptions(rides, TODAY)).toHaveLength(0);
  });

  it("tolerates one month that was not logged", () => {
    const subs = detectSubscriptions(
      [
        charge("2026-07-15", 1990, "iCloud"),
        charge("2026-09-15", 1990, "iCloud"),
        charge("2026-10-15", 1990, "iCloud"),
      ],
      TODAY,
    );
    expect(subs[0]!.chargeCount).toBe(3);
  });

  it("marks old ones as stopped, forgets very old ones and sorts active first", () => {
    const subs = detectSubscriptions(
      [
        ...["2026-06-01", "2026-07-01", "2026-08-01"].map((d) => charge(d, 9990, "Academia")),
        ...["2026-09-12", "2026-10-12", "2026-11-12"].map((d) => charge(d, 1490, "Deezer")),
        ...["2025-01-01", "2025-02-01", "2025-03-01"].map((d) => charge(d, 990, "Old app")),
      ],
      TODAY,
    );
    expect(subs.map((s) => [s.key, s.active])).toEqual([
      ["deezer", true],
      ["academia", false],
    ]);
    expect(subscriptionTotals(subs)).toEqual({ monthlyMinor: 1490, yearlyMinor: 17880 });
  });

  it("ignores future-dated entries and entries without a name", () => {
    const subs = detectSubscriptions(
      [
        charge("2026-10-01", 500, null),
        charge("2026-11-01", 500, null),
        charge("2026-12-01", 500, null),
        ...["2026-11-25", "2026-12-25", "2027-01-25"].map((d) => charge(d, 3000, "Gym")),
      ],
      TODAY,
    );
    expect(subs).toHaveLength(0);
  });
});
