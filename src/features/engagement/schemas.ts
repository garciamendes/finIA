import { z } from "zod";
import { CHALLENGE_KINDS } from "@/db/schema";
import { NO_SPEND_TARGETS } from "./challenges";

export const startChallengeSchema = z
  .object({
    householdId: z.uuid(),
    kind: z.enum(CHALLENGE_KINDS),
    categoryId: z.uuid().nullable().default(null),
    target: z
      .number()
      .int()
      .refine((v) => (NO_SPEND_TARGETS as readonly number[]).includes(v))
      .nullable()
      .default(null),
  })
  .refine((v) => (v.kind === "no_category") === (v.categoryId !== null), { path: ["categoryId"] })
  .refine((v) => (v.kind === "no_spend_days") === (v.target !== null), { path: ["target"] });

export const dropChallengeSchema = z.object({ id: z.uuid() });
