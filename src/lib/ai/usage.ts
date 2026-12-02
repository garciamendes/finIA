import type { AI_FEATURES } from "@/db/schema";

export type AiFeature = (typeof AI_FEATURES)[number];

/** Usage is counted per calendar month in UTC (the cap resets on the 1st). */
export function usageMonth(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

export type UsageState = { usedTokens: number; capTokens: number; percent: number; exhausted: boolean };

export function usageState(usedTokens: number, capTokens: number): UsageState {
  const percent = capTokens > 0 ? Math.min(100, Math.floor((usedTokens / capTokens) * 100)) : 100;
  return { usedTokens, capTokens, percent, exhausted: capTokens <= 0 || usedTokens >= capTokens };
}
