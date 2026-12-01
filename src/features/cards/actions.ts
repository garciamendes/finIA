"use server";

import { revalidatePath } from "next/cache";
import { transactions } from "@/db/schema";
import { fail, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { payInvoiceSchema } from "./schemas";

/** Pays (all or part of) an invoice: a transfer from a bank account into the card, linked to the invoice. */
export async function payInvoice(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = payInvoiceSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const p = parsed.data;
  if (p.fromAccountId === p.cardAccountId) return fail("invalid_input");
  const result = await asUser("cards", async (tx) => {
    const rows = await tx
      .insert(transactions)
      .values({
        id: p.id,
        householdId: p.householdId,
        type: "transfer",
        amountMinor: p.amountMinor,
        accountId: p.fromAccountId,
        toAccountId: p.cardAccountId,
        occurredOn: p.paidOn,
        invoiceMonth: p.month,
      })
      .onConflictDoNothing({ target: transactions.id })
      .returning({ id: transactions.id, invoiceMonth: transactions.invoiceMonth });
    if (rows[0] && rows[0].invoiceMonth !== p.month) throw new ActionError("invalid_input");
    return { id: p.id };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}
