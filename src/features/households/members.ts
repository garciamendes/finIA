import "server-only";
import type { CurrentUser } from "@/lib/auth/session";
import { listMembers } from "./queries";

/** id + display name of every member (for filters and pickers). */
export async function memberOptions(user: CurrentUser, householdId: string) {
  const members = await listMembers(user.claims, householdId);
  return members.map((m) => ({ id: m.userId, name: m.displayName || m.email }));
}
