/**
 * Guard for the rule "every number comes from deterministic code": the model
 * may only repeat numbers it was given. Every number in its text must appear
 * in the facts we sent (formatted amounts, percentages, dates, counts).
 *
 * Numbers are compared by their digits only, so "R$ 1.234,56", "1234,56" and
 * "1,234.56" all match. Single digits are allowed freely ("2 categories",
 * "3 months") because they carry no amount.
 */
const NUMBER = /\d(?:[\d.,]*\d)?/g;

function digitsOf(token: string): string {
  return token.replace(/\D/g, "");
}

export function numberTokens(text: string): string[] {
  return (text.match(NUMBER) ?? []).map(digitsOf);
}

/** Numbers in `text` that do not appear in any of the `facts`. Empty means the text is safe to show. */
export function unverifiedNumbers(text: string, facts: string[]): string[] {
  const allowed = new Set<string>();
  for (const fact of facts) {
    for (const token of numberTokens(fact)) {
      allowed.add(token);
      // "1.234,50" may be written "1.234,5"; "12,00" may be written "12".
      allowed.add(token.replace(/0+$/, ""));
      if (token.length > 2) allowed.add(token.slice(0, -2));
    }
  }
  return [...new Set(numberTokens(text))].filter(
    (n) => n.length > 1 && !allowed.has(n) && !allowed.has(n.replace(/0+$/, "")),
  );
}
