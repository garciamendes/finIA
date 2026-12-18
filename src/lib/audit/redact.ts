/**
 * Masking rules for the audit trail (ADR-066), shared by app events. The
 * database trigger applies the same idea in `private.event_redact`.
 *
 * A sensitive value is never written: it becomes `SENSITIVE` and its field is
 * listed, so the log says that the event involved sensitive data without
 * holding it.
 */

export const SENSITIVE = "[sensitive]";

/** Field names that always hold secrets or personal data. */
const SENSITIVE_KEY =
  /(hash|secret|token|password|passcode|_enc$|endpoint|p256dh|^auth$|key$|code|email|cookie|authorization|credential|amount|balance|value|description|notes?$|body|text|name|phone|cpf|document)/i;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Redacted = { details: Record<string, unknown>; sensitiveFields: string[] };

/**
 * Masks `input`. Keys in `sensitive` and keys that look secret or personal are
 * masked; nested objects are walked with dotted field names. Plain values
 * (booleans, numbers that are not amounts, ids, short enum-like strings) stay.
 */
export function redact(input: Record<string, unknown>, sensitive: readonly string[] = []): Redacted {
  const sensitiveFields: string[] = [];
  const forced = new Set(sensitive);

  function walk(value: unknown, path: string, key: string): unknown {
    if (value === null || value === undefined) return value ?? null;
    if (forced.has(path) || forced.has(key) || SENSITIVE_KEY.test(key)) {
      sensitiveFields.push(path);
      return SENSITIVE;
    }
    if (Array.isArray(value)) return value.map((v, i) => walk(v, `${path}[${i}]`, key));
    if (typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = walk(v, `${path}.${k}`, k);
      return out;
    }
    if (typeof value === "string" && !UUID.test(value) && value.length > 64) {
      // Long free text is masked whatever its name.
      sensitiveFields.push(path);
      return SENSITIVE;
    }
    return value;
  }

  const details: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) details[k] = walk(v, k, k);
  return { details, sensitiveFields };
}

/** `m•••@gmail.com`: enough to tell accounts apart in a log, not the address. */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const at = email.lastIndexOf("@");
  if (at < 1) return SENSITIVE;
  return `${email[0]}•••${email.slice(at)}`;
}

/** Keeps the network, drops the host part: `177.12.x.x`, `2804:14c:5b::x`. */
export function maskIp(ip: string | null | undefined): string | null {
  if (!ip || ip === "unknown") return null;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(ip);
  if (v4) return `${v4[1]}.${v4[2]}.x.x`;
  if (ip.includes(":")) return `${ip.split(":").slice(0, 3).join(":")}::x`;
  return SENSITIVE;
}
