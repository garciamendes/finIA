import { describe, expect, it } from "vitest";
import { forecastPath, monthForecast } from "./month-forecast";

describe("monthForecast", () => {
  const upcoming = [
    { kind: "invoice" as const, dueOn: "2026-12-02", amountMinor: 80_000, direction: "out" as const }, // overdue
    { kind: "rule" as const, dueOn: "2026-12-10", amountMinor: 150_000, direction: "out" as const },
    { kind: "entry" as const, dueOn: "2026-12-15", amountMinor: 20_000, direction: "out" as const },
    { kind: "invoice" as const, dueOn: "2026-12-20", amountMinor: 50_000, direction: "out" as const },
    { kind: "rule" as const, dueOn: "2026-12-20", amountMinor: 400_000, direction: "in" as const },
    { kind: "rule" as const, dueOn: "2026-12-12", amountMinor: 9_000, direction: "none" as const },
    { kind: "rule" as const, dueOn: "2027-01-05", amountMinor: 150_000, direction: "out" as const },
  ];

  it("adds bills, card bills, income and everyday spending until the month's end", () => {
    const f = monthForecast({ today: "2026-12-06", liquidMinor: 300_000, upcoming, dailySpendMinor: 5_000 });
    expect(f).toMatchObject({
      endOn: "2026-12-31",
      startMinor: 300_000,
      billsMinor: 170_000,
      invoicesMinor: 130_000,
      incomeMinor: 400_000,
      daysLeft: 25,
      everydayMinor: 125_000,
      endMinor: 275_000,
    });
    expect(f.days).toHaveLength(26);
    expect(f.days[0]).toEqual({ day: "2026-12-06", balanceMinor: 220_000 }); // overdue bill counts today
    expect(f.days.at(-1)).toEqual({ day: "2026-12-31", balanceMinor: f.endMinor });
  });

  it("finds the lowest point before income arrives", () => {
    const f = monthForecast({ today: "2026-12-06", liquidMinor: 300_000, upcoming, dailySpendMinor: 5_000 });
    // Dec 19: 300k − 80k − 150k − 20k − 13 days × 5k.
    expect(f.low).toEqual({ day: "2026-12-19", balanceMinor: -15_000 });
  });

  it("has a single day on the month's last day", () => {
    const f = monthForecast({ today: "2026-12-31", liquidMinor: 1_000, upcoming: [], dailySpendMinor: 5_000 });
    expect(f.daysLeft).toBe(0);
    expect(f.everydayMinor).toBe(0);
    expect(f.endMinor).toBe(1_000);
    expect(f.days).toEqual([{ day: "2026-12-31", balanceMinor: 1_000 }]);
  });
});

describe("forecastPath", () => {
  it("draws zero only when cash goes below it", () => {
    const up = forecastPath(
      [
        { day: "2026-12-30", balanceMinor: 200 },
        { day: "2026-12-31", balanceMinor: 100 },
      ],
      100,
      40,
    );
    expect(up.zeroY).toBeNull();
    expect(up.line).toBe("M0.0 4.0 L100.0 36.0");
    const down = forecastPath(
      [
        { day: "2026-12-30", balanceMinor: 100 },
        { day: "2026-12-31", balanceMinor: -100 },
      ],
      100,
      40,
    );
    expect(down.zeroY).toBe(20);
  });
});
