import { z } from "zod";
import { CATEGORY_KINDS, COLOR_KEYS } from "@/db/schema";
import { CATEGORY_ICON_KEYS } from "./icons";

const fields = {
  name: z
    .string()
    .trim()
    .min(1, { message: "validation.nameRequired" })
    .max(40, { message: "validation.categoryNameTooLong" }),
  icon: z.enum(CATEGORY_ICON_KEYS as [string, ...string[]]),
  color: z.enum(COLOR_KEYS),
  parentId: z.uuid().nullable(),
};

export const createCategorySchema = z.object({ householdId: z.uuid(), kind: z.enum(CATEGORY_KINDS), ...fields });
export const updateCategorySchema = z.object({ categoryId: z.uuid(), ...fields });
export const archiveCategorySchema = z.object({ categoryId: z.uuid(), archived: z.boolean() });
