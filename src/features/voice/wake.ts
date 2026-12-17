import { APP_NAME } from "@/lib/config";

/** Voice commands (ADR-058): the assistant's name and the words around it. */

export const DEFAULT_ASSISTANT_NAME = APP_NAME;
export const MAX_ASSISTANT_NAME = 30;

export function assistantName(saved: string | null | undefined): string {
  return saved?.trim() || DEFAULT_ASSISTANT_NAME;
}

const GREETINGS = ["e ai", "ei", "ey", "hey", "oi", "ola", "ok", "okay", "hi", "hello"];

/** Lower case without accents, one character for one character (NFC input). */
function fold(text: string): string {
  return [...text].map((ch) => ch.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().slice(0, 1) || ch).join("");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Drops "ei Júnior," from the start of a command, so "ei ByeMoney, padaria 30"
 * reads "padaria 30". Speech recognition may split the name ("bye money"), so
 * spaces inside the name are optional. Text without the name is returned as is.
 */
export function stripWakeName(text: string, name: string): string {
  const original = text.normalize("NFC");
  const letters = [...fold(name).replace(/\s+/g, "")];
  if (letters.length === 0) return original.trim();
  const namePattern = letters.map(escape).join("\\s*");
  const greetings = GREETINGS.map((g) => g.split(" ").map(escape).join("\\s+")).join("|");
  const match = new RegExp(`^\\s*(?:(?:${greetings})[\\s,!.]*)?${namePattern}(?![\\p{L}\\p{N}])[\\s,!.:;-]*`, "u").exec(
    fold(original),
  );
  if (!match) return original.trim();
  const rest = [...original]
    .slice([...match[0]].length)
    .join("")
    .trim();
  return rest || original.trim();
}

const YES = /^(sim|s|pode|pode sim|claro|quero|ok|okay|isso|confirmo|confirma|bora|beleza|yes|yeah|yep|sure)\b/;
const NO = /^(nao|n|no|nope|nem|deixa|cancela|cancelar)\b/;

/** "Sim" / "não" dictated as the answer to a question, or null when it is neither. */
export function readYesNo(answer: string | null | undefined): boolean | null {
  const text = fold(answer ?? "")
    .replace(/[^\p{L}\s]/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
  if (YES.test(text)) return true;
  if (NO.test(text)) return false;
  return null;
}
