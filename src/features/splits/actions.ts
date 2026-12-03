"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { SETTLEMENT_KINDS, settlementReceipts, settlements } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { ISO_DAY } from "@/lib/dates";
import { MAX_AMOUNT_MINOR } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const recordSchema = z
  .object({
    id: z.uuid(),
    householdId: z.uuid(),
    fromUserId: z.uuid(),
    toUserId: z.uuid(),
    kind: z.enum(SETTLEMENT_KINDS).default("payment"),
    amountMinor: z.number().int().min(1).max(MAX_AMOUNT_MINOR),
    /** A payment that marks this registered debt as paid. */
    settlesId: z.uuid().nullable().default(null),
    settledOn: z.string().regex(ISO_DAY),
    note: z
      .string()
      .trim()
      .max(120)
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .default(null),
  })
  .refine((v) => v.fromUserId !== v.toUserId, "same member")
  .refine((v) => v.settlesId === null || v.kind === "payment", "only payments settle a debt");

/**
 * "Settle up" (kind "payment"): one member paid another back. "Register a
 * debt" (kind "debt"): `fromUserId` now owes `toUserId` the amount.
 */
export async function recordSettlement(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = recordSchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("settlements", async (tx) => {
    await tx.insert(settlements).values(parsed.data).onConflictDoNothing({ target: settlements.id });
    return { id: parsed.data.id };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function deleteSettlement(input: unknown): Promise<ActionResult> {
  const parsed = z.object({ id: z.uuid() }).safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("settlements", async (tx) => {
    const [receipt] = await tx
      .select({ storagePath: settlementReceipts.storagePath })
      .from(settlementReceipts)
      .where(eq(settlementReceipts.settlementId, parsed.data.id));
    const rows = await tx
      .delete(settlements)
      .where(eq(settlements.id, parsed.data.id))
      .returning({ id: settlements.id });
    if (rows.length === 0) throw new ActionError("forbidden");
    if (receipt) {
      // The row delete (and its receipt row) rolls back if the file cannot be removed.
      const supabase = await createSupabaseServerClient();
      const { error } = await supabase.storage.from("attachments").remove([receipt.storagePath]);
      if (error) throw new Error(`storage remove failed: ${error.message}`);
    }
  });
  if (result.ok) revalidatePath("/", "layout");
  return result.ok ? ok() : result;
}
