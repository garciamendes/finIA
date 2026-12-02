import { merchantKey, normalizeText } from "./merchant";

export type CategoryRef = { id: string; name: string; kind: "expense" | "income"; archived: boolean };

/** Built-in hints for a first import with no history: keywords → default category (English and Portuguese names). */
const KEYWORDS: { words: string[]; names: string[]; kind: "expense" | "income" }[] = [
  {
    words: ["uber", "99app", "99 pop", "99pop", "cabify", "lyft"],
    names: ["ride-hailing", "aplicativos de corrida"],
    kind: "expense",
  },
  {
    words: [
      "ifood",
      "rappi",
      "restaurante",
      "lanchonete",
      "pizzaria",
      "burger",
      "mcdonald",
      "padaria",
      "cafe",
      " bar ",
    ],
    names: ["restaurants", "restaurantes"],
    kind: "expense",
  },
  {
    words: ["supermercado", "mercado", "carrefour", "atacadao", "assai", "pao de acucar", "hortifruti", "grocery"],
    names: ["groceries", "mercado"],
    kind: "expense",
  },
  {
    words: ["posto", "shell", "ipiranga", "petrobras", "combustivel", "gas station"],
    names: ["fuel", "combustivel"],
    kind: "expense",
  },
  {
    words: ["farmacia", "drogaria", "droga raia", "drogasil", "pague menos", "pharmacy"],
    names: ["pharmacy", "farmacia"],
    kind: "expense",
  },
  {
    words: [
      "netflix",
      "spotify",
      "disney",
      "hbo",
      "max.com",
      "prime video",
      "amazon prime",
      "youtube",
      "apple.com",
      "icloud",
      "google one",
      "deezer",
      "globoplay",
    ],
    names: ["subscriptions", "assinaturas"],
    kind: "expense",
  },
  { words: ["aluguel", "rent"], names: ["rent", "aluguel"], kind: "expense" },
  {
    words: [
      "enel",
      "cemig",
      "copel",
      "sabesp",
      " light ",
      "energia",
      "agua",
      "coelce",
      "celpe",
      "neoenergia",
      "comgas",
    ],
    names: ["utilities", "contas da casa"],
    kind: "expense",
  },
  {
    words: ["vivo", "claro", "tim ", "oi ", "net ", "internet"],
    names: ["internet & phone", "internet e celular"],
    kind: "expense",
  },
  {
    words: ["metro", "onibus", "bilhete unico", "cptm", "sptrans", "brt"],
    names: ["public transport", "transporte publico"],
    kind: "expense",
  },
  {
    words: ["unimed", "amil", "bradesco saude", "sulamerica", "hapvida"],
    names: ["health insurance", "plano de saude"],
    kind: "expense",
  },
  {
    words: ["iof", "tarifa", "anuidade", "juros", "imposto", "darf", "ipva", "iptu"],
    names: ["taxes & fees", "impostos e taxas"],
    kind: "expense",
  },
  { words: ["petz", "cobasi", "petshop", "pet shop", "veterinari"], names: ["pets"], kind: "expense" },
  {
    words: ["amazon", "mercado livre", "mercadolivre", "shopee", "magalu", "americanas", "aliexpress", "shein"],
    names: ["shopping", "compras"],
    kind: "expense",
  },
  { words: ["salario", "salary", "payroll", "folha"], names: ["salary", "salario"], kind: "income" },
  {
    words: ["rendimento", "dividendo", "juros sobre", "resgate"],
    names: ["investments", "investimentos"],
    kind: "income",
  },
  { words: ["estorno", "reembolso", "refund", "cashback"], names: ["refunds", "reembolsos"], kind: "income" },
];

export type SuggestionSource = "learned" | "history" | "keyword";
export type Suggestion = { categoryId: string; source: SuggestionSource } | null;

export type SuggestContext = {
  categories: CategoryRef[];
  /** Learned pairs from earlier imports: `${kind}:${merchant}` → category id. */
  learned: Map<string, string>;
  /** Most used category per merchant in past entries: `${kind}:${merchant}` → category id. */
  history: Map<string, string>;
};

/** Suggests a category for one statement line: learned map, then history, then built-in keywords. */
export function suggestCategory(description: string, kind: "expense" | "income", ctx: SuggestContext): Suggestion {
  const active = new Map(ctx.categories.filter((c) => !c.archived && c.kind === kind).map((c) => [c.id, c]));
  const key = `${kind}:${merchantKey(description)}`;
  const learned = ctx.learned.get(key);
  if (learned && active.has(learned)) return { categoryId: learned, source: "learned" };
  const past = ctx.history.get(key);
  if (past && active.has(past)) return { categoryId: past, source: "history" };

  const text = ` ${normalizeText(description)} `;
  for (const rule of KEYWORDS) {
    if (rule.kind !== kind || !rule.words.some((w) => text.includes(w))) continue;
    const match = [...active.values()].find((c) => rule.names.includes(normalizeText(c.name)));
    if (match) return { categoryId: match.id, source: "keyword" };
  }
  return null;
}

/** Builds the history map from past entries: the most frequent category per merchant and kind. */
export function historyMap(
  entries: { description: string | null; kind: "expense" | "income"; categoryId: string | null }[],
) {
  const counts = new Map<string, Map<string, number>>();
  for (const e of entries) {
    if (!e.description || !e.categoryId) continue;
    const merchant = merchantKey(e.description);
    if (!merchant) continue;
    const key = `${e.kind}:${merchant}`;
    const inner = counts.get(key) ?? new Map<string, number>();
    inner.set(e.categoryId, (inner.get(e.categoryId) ?? 0) + 1);
    counts.set(key, inner);
  }
  const out = new Map<string, string>();
  for (const [key, inner] of counts) {
    out.set(key, [...inner.entries()].sort((a, b) => b[1] - a[1])[0]![0]);
  }
  return out;
}
