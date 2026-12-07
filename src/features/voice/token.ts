import { createHash, randomBytes } from "node:crypto";

/** Personal voice keys (ADR-058). The plaintext is shown once; only the hash is stored. */

export const VOICE_TOKEN_PREFIX = "bmv_";

export function hashVoiceToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function newVoiceToken(): { token: string; hash: string } {
  const token = `${VOICE_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashVoiceToken(token) };
}

/** The key from an `Authorization: Bearer …` header, or null when it is not shaped like one. */
export function bearerToken(header: string | null): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header?.trim() ?? "");
  const token = match?.[1] ?? null;
  return token && token.startsWith(VOICE_TOKEN_PREFIX) && token.length <= 100 ? token : null;
}
