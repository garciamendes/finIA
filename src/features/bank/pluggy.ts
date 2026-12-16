import "server-only";
import { serverEnv } from "@/lib/env.server";
import type { BankAccount, BankTransaction } from "./rows";

/** A provider call failed. `code` is what the user is told. */
export class BankError extends Error {
  constructor(public readonly code: "bank_auth" | "bank_item" | "bank_unavailable") {
    super(code);
  }
}

const TIMEOUT_MS = 20_000;
/** Transactions pages to follow per account and sync (500 each). */
const MAX_PAGES = 10;

async function call<T>(path: string, init: RequestInit & { apiKey?: string } = {}): Promise<T> {
  const { apiKey, headers, ...rest } = init;
  let response: Response;
  try {
    response = await fetch(new URL(path, serverEnv().PLUGGY_API_URL), {
      ...rest,
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...(apiKey ? { "x-api-key": apiKey } : {}),
        ...headers,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new BankError("bank_unavailable");
  }
  if (response.status === 401 || response.status === 403) throw new BankError("bank_auth");
  if (response.status === 404 || response.status === 400) throw new BankError("bank_item");
  if (!response.ok) throw new BankError("bank_unavailable");
  return (await response.json()) as T;
}

/** Exchanges the member's client id and secret for a short-lived API key. */
export async function pluggyApiKey(clientId: string, clientSecret: string): Promise<string> {
  const body = await call<{ apiKey?: string }>("/auth", {
    method: "POST",
    body: JSON.stringify({ clientId, clientSecret }),
  });
  if (!body.apiKey) throw new BankError("bank_auth");
  return body.apiKey;
}

type PluggyAccount = {
  id: string;
  name?: string | null;
  marketingName?: string | null;
  number?: string | null;
  type?: string | null;
  subtype?: string | null;
  currencyCode?: string | null;
  balance?: number | null;
  itemId?: string | null;
  creditData?: { creditLimit?: number | null; availableCreditLimit?: number | null } | null;
};

function toBankAccount(a: PluggyAccount, itemId: string): BankAccount {
  return {
    id: a.id,
    itemId,
    name: (a.marketingName || a.name || a.number || a.id).slice(0, 80),
    number: a.number ?? null,
    kind: a.type === "CREDIT" ? "card" : "bank",
    currency: a.currencyCode ?? null,
    balance: {
      balance: a.balance ?? null,
      creditLimit: a.creditData?.creditLimit ?? null,
      availableCreditLimit: a.creditData?.availableCreditLimit ?? null,
    },
  };
}

/** Accounts and cards of one connection (item). */
export async function pluggyAccounts(apiKey: string, itemId: string): Promise<BankAccount[]> {
  const body = await call<{ results?: PluggyAccount[] }>(`/accounts?itemId=${encodeURIComponent(itemId)}`, { apiKey });
  return (body.results ?? []).map((a) => toBankAccount(a, itemId));
}

/** One account or card, with its current balance. */
export async function pluggyAccount(apiKey: string, accountId: string): Promise<BankAccount> {
  const a = await call<PluggyAccount>(`/accounts/${encodeURIComponent(accountId)}`, { apiKey });
  return toBankAccount(a, a.itemId ?? "");
}

/** Posted and pending lines of one account between two days (inclusive). */
export async function pluggyTransactions(
  apiKey: string,
  accountId: string,
  from: string,
  to: string,
): Promise<BankTransaction[]> {
  const out: BankTransaction[] = [];
  let query = `?accountId=${encodeURIComponent(accountId)}&dateFrom=${from}&dateTo=${to}`;
  for (let page = 0; page < MAX_PAGES; page++) {
    const body = await call<{ results?: BankTransaction[]; next?: string | null }>(`/v2/transactions${query}`, {
      apiKey,
    });
    out.push(...(body.results ?? []));
    if (!body.next) break;
    query = body.next.startsWith("?") ? body.next : `?${body.next}`;
  }
  return out;
}
