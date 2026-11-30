type Messages = { [key: string]: string | Messages };

export function flattenKeys(messages: Messages, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(messages)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out.set(path, value);
    else for (const [k, v] of flattenKeys(value, path)) out.set(k, v);
  }
  return out;
}

/** Returns human-readable problems; empty array means the catalogs match. */
export function compareMessageKeys(catalogs: Record<string, Messages>): string[] {
  const flattened = Object.entries(catalogs).map(([locale, messages]) => [locale, flattenKeys(messages)] as const);
  const allKeys = new Set(flattened.flatMap(([, keys]) => [...keys.keys()]));
  const problems: string[] = [];
  for (const key of [...allKeys].sort()) {
    for (const [locale, keys] of flattened) {
      const value = keys.get(key);
      if (value === undefined) problems.push(`${locale} is missing "${key}"`);
      else if (value.trim() === "") problems.push(`${locale} has an empty value for "${key}"`);
    }
  }
  return problems;
}
