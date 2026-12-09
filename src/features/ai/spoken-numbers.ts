/**
 * Spoken numbers to digits, for dictated notes without the model (ADR-058):
 * Siri and the browser's speech recognition often write small amounts as words
 * ("padaria trinta", "cinquenta e cinco reais", "thirty five dollars").
 * Only runs of number words are replaced; everything else is kept as is.
 */

const UNITS: Record<string, number> = {
  zero: 0,
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezasseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  cincoenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
  cem: 100,
  cento: 100,
  duzentos: 200,
  duzentas: 200,
  trezentos: 300,
  trezentas: 300,
  quatrocentos: 400,
  quatrocentas: 400,
  quinhentos: 500,
  quinhentas: 500,
  seiscentos: 600,
  seiscentas: 600,
  setecentos: 700,
  setecentas: 700,
  oitocentos: 800,
  oitocentas: 800,
  novecentos: 900,
  novecentas: 900,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const HUNDRED = new Set(["hundred"]);
const THOUSAND = new Set(["mil", "thousand"]);
/** "e" / "and" only join number words ("trinta e cinco"). */
const JOIN = new Set(["e", "and"]);
/** "um" / "uma" / "one" alone are usually articles ("uma coxinha"), not amounts. */
const ARTICLES = new Set(["um", "uma", "one"]);

const fold = (w: string) => w.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const isNumberWord = (w: string) => w in UNITS || HUNDRED.has(w) || THOUSAND.has(w);

/** Value of a run of number words, or null when it does not read as one number. */
function valueOf(words: string[]): number | null {
  let total = 0;
  let current = 0;
  for (const w of words) {
    if (w in UNITS) current += UNITS[w]!;
    else if (HUNDRED.has(w)) current = (current || 1) * 100;
    else if (THOUSAND.has(w)) {
      total += (current || 1) * 1000;
      current = 0;
    } else return null;
  }
  return total + current;
}

/**
 * Replaces spoken numbers with digits: "padaria trinta e cinco" → "padaria 35",
 * "dois mil e quinhentos" → "2500". "Reais e cinquenta centavos" becomes a
 * decimal: "trinta reais e cinquenta centavos" → "30,50 reais".
 */
export function spokenNumbersToDigits(text: string): string {
  const tokens = text.split(/(\s+)/);
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const word = fold(tokens[i]!.replace(/[.,!?;:]+$/, ""));
    if (!isNumberWord(word)) {
      out.push(tokens[i]!);
      i += 1;
      continue;
    }
    // Collect number words, joined by spaces and "e"/"and".
    const words = [word];
    let end = i; // index of the last token used
    let j = i + 2;
    while (j < tokens.length) {
      const next = fold(tokens[j]!.replace(/[.,!?;:]+$/, ""));
      if (isNumberWord(next)) {
        words.push(next);
        end = j;
        j += 2;
      } else if (
        JOIN.has(next) &&
        j + 2 < tokens.length &&
        isNumberWord(fold(tokens[j + 2]!.replace(/[.,!?;:]+$/, "")))
      ) {
        j += 2;
      } else break;
    }
    const value = valueOf(words);
    if (value === null || (words.length === 1 && ARTICLES.has(words[0]!))) {
      out.push(tokens[i]!);
      i += 1;
      continue;
    }
    const trailing = /[.,!?;:]+$/.exec(tokens[end]!)?.[0] ?? "";
    out.push(String(value) + trailing);
    i = end + 1;
  }
  return out
    .join("")
    .replace(
      /(\d+)\s+(reais|real|dolares|dollars?)\s+(?:e|and)\s+(\d{1,2})\s+(centavos?|cents?)/giu,
      (_m, a, cur, c) => `${a},${String(c).padStart(2, "0")} ${cur}`,
    );
}
