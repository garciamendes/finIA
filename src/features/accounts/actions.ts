"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { accounts, creditCardDetails } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { archiveAccountSchema, createAccountSchema, updateAccountSchema } from "./schemas";

export async function createAccount(input: unknown): Promise<ActionResult<{ accountId: string }>> {
  const parsed = createAccountSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { householdId, type, ownership, name, initialBalanceMinor, color, creditCard } = parsed.data;
  if ((type === "credit_card") !== (creditCard !== null)) return fail("invalid_input");

  const result = await asUser("accounts", async (tx, user) => {
    const [row] = await tx
      .insert(accounts)
      .values({
        householdId,
        type,
        ownership,
        ownerUserId: ownership === "personal" ? user.id : null,
        name,
        initialBalanceMinor,
        color,
      })
      .returning({ id: accounts.id });
    if (creditCard) {
      await tx.insert(creditCardDetails).values({ accountId: row!.id, householdId, ...creditCard });
    }
    return { accountId: row!.id };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function updateAccount(input: unknown): Promise<ActionResult> {
  const parsed = updateAccountSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { accountId, name, initialBalanceMinor, color, creditCard } = parsed.data;

  const result = await asUser("accounts", async (tx) => {
    const updated = await tx
      .update(accounts)
      .set({ name, initialBalanceMinor, color })
      .where(eq(accounts.id, accountId))
      .returning({ householdId: accounts.householdId, type: accounts.type });
    const account = updated[0];
    if (!account) throw new ActionError("forbidden");
    if (account.type === "credit_card" && creditCard) {
      await tx
        .insert(creditCardDetails)
        .values({ accountId, householdId: account.householdId, ...creditCard })
        .onConflictDoUpdate({ target: creditCardDetails.accountId, set: creditCard });
    }
  });
  if (result.ok) revalidatePath("/", "layout");
  return result.ok ? ok() : result;
}

export async function setAccountArchived(input: unknown): Promise<ActionResult> {
  const parsed = archiveAccountSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { accountId, archived } = parsed.data;
  const result = await asUser("accounts", async (tx) => {
    const updated = await tx
      .update(accounts)
      .set({ archivedAt: archived ? new Date() : null })
      .where(and(eq(accounts.id, accountId)))
      .returning({ id: accounts.id });
    if (updated.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) revalidatePath("/", "layout");
  return result.ok ? ok() : result;
}
