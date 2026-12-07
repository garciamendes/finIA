// A tiny stand-in for the Anthropic Messages API used by the e2e tests, so AI
// flows run in CI without a key or network. The app talks to it through
// ANTHROPIC_BASE_URL. Answers are canned but shaped like the real API, and
// they only repeat numbers they were given (the app rejects anything else).
import { createServer } from "node:http";

const PORT = Number(process.env.ANTHROPIC_STUB_PORT ?? 4010);

function message(content, stopReason = "end_turn") {
  return {
    id: `msg_stub_${Date.now()}`,
    type: "message",
    role: "assistant",
    model: "stub",
    content,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 200, output_tokens: 50, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
  };
}

const json = (value) => message([{ type: "text", text: JSON.stringify(value) }]);

function textOf(content) {
  if (typeof content === "string") return content;
  return content
    .map((b) => (b.type === "text" ? b.text : b.type === "tool_result" ? String(b.content) : ""))
    .join("\n");
}

function firstRef(text, kind) {
  return text.match(new RegExp(`^(c\\d+): ${kind} /`, "m"))?.[1] ?? null;
}

function respond(body) {
  const system = typeof body.system === "string" ? body.system : textOf(body.system ?? []);
  const last = body.messages[body.messages.length - 1];
  const lastText = textOf(last.content);

  if (system.startsWith("You turn a short note")) {
    const note = lastText.split("Note:").pop() ?? "";
    const amount = note.match(/\d+(?:[.,]\d+)?/)?.[0];
    return json({
      understood: Boolean(amount),
      action: /\b(editar|change|update)\b/i.test(note)
        ? "set"
        : /\b(soma|somar|mais)\b/i.test(note)
          ? "increase"
          : "add",
      type: /received|salary|recebi/i.test(note) ? "income" : "expense",
      amountText: amount ?? "",
      daysAgo: /yesterday|ontem/i.test(note) ? 1 : null,
      date: null,
      merchant: /bakery/i.test(note) ? "Bakery" : /padaria/i.test(note) ? "Padaria" : "Purchase",
      category: firstRef(lastText, "expense"),
      account: null,
    });
  }
  if (system.startsWith("You read a photo")) {
    return json({
      isReceipt: true,
      merchant: "Corner Market",
      totalText: "23.50",
      date: null,
      items: [
        { description: "Bread", amountText: "3.50" },
        { description: "Coffee", amountText: "20.00" },
      ],
      category: firstRef(lastText, "expense"),
      payment: "credit",
      account: null,
    });
  }
  if (system.startsWith("You categorize")) {
    const lines = lastText.split("Lines:").pop().trim().split("\n");
    return json({ picks: lines.map((_, i) => ({ line: i + 1, category: firstRef(lastText, "expense") })) });
  }
  if (system.startsWith("You write a short monthly summary")) {
    const facts = JSON.parse(lastText.slice(lastText.indexOf("{")));
    return json({ headline: `Spending was ${facts.spending}.`, paragraphs: [`Income was ${facts.income}.`] });
  }
  if (system.startsWith("You explain one finding")) {
    return json({
      explanation: "The app found this by comparing your entries with your usual pattern.",
      nextStep: "Open the entry and check it against your statement.",
    });
  }
  if (system.startsWith("You are the assistant")) {
    // The question being answered (skipping the app's "these numbers are not in any tool result" retry note).
    const asked = textOf(
      body.messages.findLast(
        (m) => m.role === "user" && typeof m.content === "string" && !m.content.startsWith("These numbers"),
      ).content,
    );
    if (/invent/i.test(asked)) return message([{ type: "text", text: "You spent 987654 on nothing." }]);
    if (Array.isArray(last.content) && last.content.some((b) => b.type === "tool_result")) {
      const result = JSON.parse(last.content.find((b) => b.type === "tool_result").content);
      return message([{ type: "text", text: `You spent ${result.total} this month.` }]);
    }
    const month = new Date().toISOString().slice(0, 7);
    return message(
      [{ type: "tool_use", id: `toolu_${Date.now()}`, name: "spending_by_category", input: { month } }],
      "tool_use",
    );
  }
  return message([{ type: "text", text: "{}" }]);
}

createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") return res.end("ok");
  if (req.method !== "POST" || !req.url?.startsWith("/v1/messages")) {
    res.statusCode = 404;
    return res.end();
  }
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    try {
      const out = respond(JSON.parse(raw));
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(out));
    } catch (error) {
      res.statusCode = 500;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: String(error) } }));
    }
  });
}).listen(PORT, "127.0.0.1", () => console.log(`anthropic stub on :${PORT}`));
