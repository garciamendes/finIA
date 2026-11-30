"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { categories } from "@/db/schema";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { ActionError, asUser } from "@/lib/actions/as-user";
import { archiveCategorySchema, createCategorySchema, updateCategorySchema } from "./schemas";

export async function createCategory(input: unknown): Promise<ActionResult<{ categoryId: string }>> {
  const parsed = createCategorySchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const result = await asUser("categories", async (tx) => {
    const [row] = await tx
      .insert(categories)
      .values({ ...parsed.data, sortOrder: 1000 })
      .returning({ id: categories.id });
    return { categoryId: row!.id };
  });
  if (result.ok) revalidatePath("/", "layout");
  return result;
}

export async function updateCategory(input: unknown): Promise<ActionResult> {
  const parsed = updateCategorySchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { categoryId, ...values } = parsed.data;
  const result = await asUser("categories", async (tx) => {
    const updated = await tx
      .update(categories)
      .set(values)
      .where(eq(categories.id, categoryId))
      .returning({ id: categories.id });
    if (updated.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) revalidatePath("/", "layout");
  return result.ok ? ok() : result;
}

export async function setCategoryArchived(input: unknown): Promise<ActionResult> {
  const parsed = archiveCategorySchema.safeParse(input);
  if (!parsed.success) return fail("invalid_input");
  const { categoryId, archived } = parsed.data;
  const result = await asUser("categories", async (tx) => {
    const updated = await tx
      .update(categories)
      .set({ archivedAt: archived ? new Date() : null })
      .where(eq(categories.id, categoryId))
      .returning({ id: categories.id });
    if (updated.length === 0) throw new ActionError("forbidden");
  });
  if (result.ok) revalidatePath("/", "layout");
  return result.ok ? ok() : result;
}
