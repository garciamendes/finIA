import type { COLOR_KEYS } from "@/db/schema";

export type QuickEntryAccount = { id: string; name: string; type: string; color: (typeof COLOR_KEYS)[number] };
export type QuickEntryCategory = {
  id: string;
  parentId: string | null;
  kind: "expense" | "income";
  name: string;
  icon: string;
  color: (typeof COLOR_KEYS)[number];
  recentUses: number;
};

/** Everything the "+" sheet needs, loaded once per page by the app layout. */
export type QuickEntryData =
  | { state: "no_household" }
  | { state: "read_only" }
  | {
      state: "ready";
      householdId: string;
      currency: string;
      timezone: string;
      accounts: QuickEntryAccount[];
      categories: QuickEntryCategory[];
      lastAccountId: string | null;
      userId: string;
      /** Other members, for "split equally". */
      members: Array<{ id: string; name: string }>;
      /** AI is configured, on for this user and under the household's monthly cap. */
      ai: boolean;
      /** What the user calls the voice assistant (ADR-058). */
      assistantName: string;
    };

/** How the sheet was opened: from a deep link (`?text=` / `?voice=1`) or the + button. */
export type QuickEntryLaunch = { text?: string; listen?: boolean };
