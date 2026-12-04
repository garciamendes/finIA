/** Household numbers the achievements are unlocked from. */
export type AchievementStats = {
  entries: number;
  members: number;
  /** Best logging streak of the person looking (achievements about habits are personal). */
  bestStreak: number;
  goalsDone: number;
  challengesWon: number;
  /** Past months that ended with more income than spending. */
  blackMonths: number;
  settlements: number;
  budgets: number;
};

type Definition = {
  id: string;
  emoji: string;
  /** "me" when it reflects the viewer's own habit, "house" when it is shared. */
  scope: "me" | "house";
  progress: (s: AchievementStats) => [current: number, goal: number];
};

/** Order is the display order: an easy start, then habits, then milestones. */
export const ACHIEVEMENTS = [
  { id: "firstEntry", emoji: "🌱", scope: "house", progress: (s) => [s.entries, 1] },
  { id: "budgetSet", emoji: "🧭", scope: "house", progress: (s) => [s.budgets, 1] },
  { id: "fullHouse", emoji: "🏠", scope: "house", progress: (s) => [s.members, 2] },
  { id: "streak7", emoji: "🔥", scope: "me", progress: (s) => [s.bestStreak, 7] },
  { id: "challengeWon", emoji: "⚡", scope: "house", progress: (s) => [s.challengesWon, 1] },
  { id: "inTheBlack", emoji: "💙", scope: "house", progress: (s) => [s.blackMonths, 1] },
  { id: "settled", emoji: "🤝", scope: "house", progress: (s) => [s.settlements, 1] },
  { id: "goalDone", emoji: "🎯", scope: "house", progress: (s) => [s.goalsDone, 1] },
  { id: "entries100", emoji: "💯", scope: "house", progress: (s) => [s.entries, 100] },
  { id: "streak30", emoji: "🏆", scope: "me", progress: (s) => [s.bestStreak, 30] },
  { id: "challenges3", emoji: "👑", scope: "house", progress: (s) => [s.challengesWon, 3] },
  { id: "blackQuarter", emoji: "💎", scope: "house", progress: (s) => [s.blackMonths, 3] },
] as const satisfies readonly Definition[];

export type AchievementId = (typeof ACHIEVEMENTS)[number]["id"];

export type Achievement = {
  id: AchievementId;
  emoji: string;
  scope: "me" | "house";
  unlocked: boolean;
  current: number;
  goal: number;
};

export function achievements(stats: AchievementStats): Achievement[] {
  return ACHIEVEMENTS.map((a) => {
    const [current, goal] = a.progress(stats);
    return {
      id: a.id,
      emoji: a.emoji,
      scope: a.scope,
      unlocked: current >= goal,
      current: Math.min(current, goal),
      goal,
    };
  });
}

/**
 * Ids to celebrate: unlocked now but not in `seen`. With no `seen` yet (first
 * visit on this device) nothing is new, so long-time users are not flooded.
 */
export function newlyUnlocked(unlocked: string[], seen: string[] | null): string[] {
  if (seen === null) return [];
  const known = new Set(seen);
  return unlocked.filter((id) => !known.has(id));
}
