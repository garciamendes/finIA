// A tiny stand-in for the Pluggy API used by the bank sync e2e tests (the app
// reads PLUGGY_API_URL). Accepts client "e2e-client" / "e2e-secret" and the
// item "item-e2e-0001", which has a checking account and a credit card,
// with balances (GET /accounts/:id).
import { createServer } from "node:http";

const PORT = Number(process.env.PLUGGY_STUB_PORT ?? 4020);
const API_KEY = "stub-api-key";

const day = (offset) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - offset);
  return `${d.toISOString().slice(0, 10)}T00:00:00.000Z`;
};

const accounts = [
  {
    id: "acc-checking",
    itemId: "item-e2e-0001",
    name: "Conta Corrente",
    marketingName: "Banco Stub",
    number: "0001/12345-6",
    type: "BANK",
    balance: 4321.09,
  },
  {
    id: "acc-card",
    itemId: "item-e2e-0001",
    name: "Cartão Stub Black",
    number: "•••• 4321",
    type: "CREDIT",
    balance: 250,
    creditData: { creditLimit: 8000, availableCreditLimit: 6500 },
  },
];

const transactions = {
  "acc-checking": () => [
    {
      id: "t1",
      providerId: "of-1",
      description: "PIX RECEBIDO SALARIO",
      amount: 5200,
      type: "CREDIT",
      status: "POSTED",
      date: day(5),
    },
    {
      id: "t2",
      providerId: "of-2",
      description: "UBER *TRIP",
      amount: -23.9,
      type: "DEBIT",
      status: "POSTED",
      date: day(3),
    },
    {
      id: "t3",
      providerId: "of-3",
      description: "PADARIA CENTRAL",
      amount: -18.5,
      type: "DEBIT",
      status: "POSTED",
      date: day(1),
    },
    { id: "t4", description: "MERCADO PENDENTE", amount: -99, type: "DEBIT", status: "PENDING", date: day(0) },
  ],
  "acc-card": () => [
    {
      id: "c1",
      description: "LOJA DE MOVEIS",
      amount: 250,
      type: "DEBIT",
      status: "POSTED",
      date: day(2),
      creditCardMetadata: { installmentNumber: 2, totalInstallments: 6 },
    },
  ],
};

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  const send = (status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  if (url.pathname === "/health") return send(200, { ok: true });
  if (req.method === "POST" && url.pathname === "/auth") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw || "{}");
    return body.clientId === "e2e-client" && body.clientSecret === "e2e-secret"
      ? send(200, { apiKey: API_KEY })
      : send(401, { message: "invalid credentials" });
  }
  if (req.headers["x-api-key"] !== API_KEY) return send(403, { message: "forbidden" });
  if (url.pathname === "/accounts") {
    return url.searchParams.get("itemId") === "item-e2e-0001"
      ? send(200, { results: accounts })
      : send(404, { message: "item not found" });
  }
  if (url.pathname.startsWith("/accounts/")) {
    const account = accounts.find((a) => a.id === decodeURIComponent(url.pathname.slice("/accounts/".length)));
    return account ? send(200, account) : send(404, { message: "account not found" });
  }
  if (url.pathname === "/v2/transactions") {
    const list = transactions[url.searchParams.get("accountId") ?? ""];
    return list ? send(200, { results: list(), next: null }) : send(404, { message: "account not found" });
  }
  send(404, { message: "not found" });
}).listen(PORT, "127.0.0.1", () => console.log(`pluggy stub on ${PORT}`));
