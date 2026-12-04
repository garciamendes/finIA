import { addDays } from "@/lib/dates";

export type Streak = {
  /** Days in a row with at least one entry logged, ending today or yesterday. */
  current: number;
  best: number;
  loggedToday: boolean;
};

/**
 * Logging streak from the local days on which someone logged an entry. A
 * streak that reached yesterday is still alive today until the day ends.
 */
export function streakFrom(days: Iterable<string>, today: string): Streak {
  const set = new Set(days);
  const loggedToday = set.has(today);
  let current = 0;
  for (let day = loggedToday ? today : addDays(today, -1); set.has(day); day = addDays(day, -1)) current++;

  let best = 0;
  for (const day of set) {
    if (set.has(addDays(day, -1))) continue; // not the start of a run
    let run = 0;
    for (let d = day; set.has(d); d = addDays(d, 1)) run++;
    best = Math.max(best, run);
  }
  return { current, best: Math.max(best, current), loggedToday };
}

/** The last `count` days (oldest first) with whether something was logged, for the streak strip. */
export function recentDays(days: Iterable<string>, today: string, count = 7): Array<{ day: string; logged: boolean }> {
  const set = new Set(days);
  return Array.from({ length: count }, (_, i) => {
    const day = addDays(today, i - count + 1);
    return { day, logged: set.has(day) };
  });
}
