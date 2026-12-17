import { z } from "zod";
import { MAX_ENTRY_TEXT } from "@/features/ai/entry";
import { MAX_ASSISTANT_NAME } from "./wake";

export const assistantNameSchema = z.object({
  name: z.string().trim().max(MAX_ASSISTANT_NAME),
});

/** Body of POST /api/voice. Siri dictation can run long; it is cut to what the entry parser takes. */
export const voiceCommandSchema = z.object({
  text: z
    .string()
    .trim()
    .min(2)
    .max(MAX_ENTRY_TEXT * 2)
    .transform((t) => t.slice(0, MAX_ENTRY_TEXT)),
  /**
   * The answer to a question the last reply asked ("Quer que vire conta
   * acumulada?"), dictated as "sim"/"não". The Shortcut sends it with the same `text`.
   */
  answer: z.string().trim().max(60).optional(),
});
