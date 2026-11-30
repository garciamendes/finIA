import "server-only";
import { listAccounts, usableAccounts } from "@/features/accounts/queries";
import { listCategories } from "@/features/categories/queries";
import { getCurrentHousehold } from "@/features/households/queries";
import type { CurrentUser } from "@/lib/auth/session";
import { can } from "@/lib/permissions/capabilities";
import type { QuickEntryData } from "./components/quick-entry/types";
import { lastUsedAccountId } from "./queries";

export async function loadQuickEntryData(user: CurrentUser): Promise<QuickEntryData> {
  const { current } = await getCurrentHousehold(user);
  if (!current) return { state: "no_household" };
  if (!can(current.role, "transactions.create")) return { state: "read_only" };
  const [accounts, categories, lastAccountId] = await Promise.all([
    listAccounts(user.claims, current.id),
    listCategories(user.claims, current.id),
    lastUsedAccountId(user.claims, current.id),
  ]);
  return {
    state: "ready",
    householdId: current.id,
    currency: current.currency,
    timezone: current.timezone,
    accounts: usableAccounts(accounts, user.id).map(({ id, name, type, color }) => ({ id, name, type, color })),
    categories: categories
      .filter((c) => !c.archived)
      .map(({ id, parentId, kind, name, icon, color, recentUses }) => ({
        id,
        parentId,
        kind,
        name,
        icon,
        color,
        recentUses,
      })),
    lastAccountId,
  };
}
