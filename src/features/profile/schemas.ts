import { z } from "zod";
import { LOCALES, THEMES } from "@/db/schema";

export const profileUpdateSchema = z.object({
  displayName: z
    .string()
    .trim()
    .max(80, { message: "validation.displayNameTooLong" })
    .transform((v) => (v === "" ? null : v))
    .optional(),
  locale: z.enum(LOCALES).optional(),
  theme: z.enum(THEMES).optional(),
});

export type ProfileUpdateInput = z.input<typeof profileUpdateSchema>;
