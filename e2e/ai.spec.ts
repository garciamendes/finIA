import { expect, test, type Page } from "@playwright/test";
import { createHousehold, signIn, uniqueEmail } from "./helpers";

// AI flows against the stub API (e2e/support/anthropic-stub.mjs). The stub
// answers like the real API; the app still parses amounts, computes dates and
// checks every number in the answers itself.

async function setUp(page: Page, name: string) {
  await signIn(page, uniqueEmail(name));
  await createHousehold(page, `${name} home`);
  await page.goto("/en");
}

async function openQuickEntry(page: Page) {
  await page.getByRole("button", { name: /^Add( transaction)?$/ }).click();
  await expect(page.getByTestId("quick-entry")).toBeVisible();
}

test("natural-language entry and receipt photo become confirmed entries", async ({ page }) => {
  test.setTimeout(60_000);
  await setUp(page, "ai-entry");

  await openQuickEntry(page);
  const sheet = page.getByTestId("quick-entry");
  // The keypad stays focused-first so phones don't pop the keyboard.
  await expect(sheet.getByLabel("Describe it or snap a receipt")).not.toBeFocused();
  await sheet.getByLabel("Describe it or snap a receipt").fill("spent 45 at the bakery yesterday");
  await sheet.getByRole("button", { name: "Fill in with AI" }).click();
  await expect(page.getByTestId("ai-proposal")).toBeVisible();
  await expect(page.getByTestId("ai-proposal-amount")).toHaveText("−$45.00");
  await expect(page.getByTestId("ai-proposal")).toContainText("Bakery");
  await page.getByTestId("ai-proposal-confirm").click();
  await expect(page.getByText("Saved $45.00")).toBeVisible();
  await expect(page.getByTestId("transaction-row").filter({ hasText: "Bakery" })).toBeVisible();

  // Another "bakery" this month asks before turning the first one into a running tab; "No" notes nothing.
  await openQuickEntry(page);
  await sheet.getByLabel("Describe it or snap a receipt").fill("spent 12 at the bakery yesterday");
  await sheet.getByRole("button", { name: "Fill in with AI" }).click();
  await expect(page.getByTestId("ai-convert-question")).toContainText("Turn Bakery into a running tab");
  await page.getByTestId("ai-edit-proposal").getByRole("button", { name: "No" }).click();
  await expect(page.getByText("Without a running tab I won't log Bakery again")).toBeVisible();

  // "Yes" turns it into a tab: $45 so far plus this $12.
  await openQuickEntry(page);
  await sheet.getByLabel("Describe it or snap a receipt").fill("spent 12 at the bakery yesterday");
  await sheet.getByRole("button", { name: "Fill in with AI" }).click();
  await page.getByTestId("ai-edit-confirm").click();
  await expect(page.getByText("$12.00 noted on Bakery. Total: $57.00")).toBeVisible();

  // Receipt: the photo is read, confirmed with one tap and attached to the entry.
  await openQuickEntry(page);
  await sheet.getByTestId("receipt-input").setInputFiles("public/icons/icon-192.png");
  await expect(page.getByTestId("ai-proposal-amount")).toHaveText("−$23.50");
  await expect(page.getByTestId("ai-proposal")).toContainText("2 items on the receipt");
  await page.getByTestId("ai-proposal-confirm").click();
  await expect(page.getByText("Saved $23.50")).toBeVisible();
  const row = page.getByTestId("transaction-row").filter({ hasText: "Corner Market" });
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.getByRole("img", { name: /receipt/i })).toBeVisible();

  // The same purchase again, now as a PDF (e.g. an NF-e): the payment kind is shown and the
  // entry saved above is flagged as a possible duplicate before anything is saved.
  await page.goto("/en");
  await openQuickEntry(page);
  const pdf = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  await sheet
    .getByTestId("receipt-input")
    .setInputFiles({ name: "nota.pdf", mimeType: "application/pdf", buffer: pdf });
  await expect(page.getByTestId("ai-proposal-amount")).toHaveText("−$23.50");
  await expect(page.getByTestId("ai-proposal")).toContainText("Credit on the receipt");
  await expect(page.getByTestId("ai-proposal-duplicate")).toContainText("Corner Market");
  await expect(page.getByTestId("ai-proposal")).toContainText("The PDF will be attached");
});

test("import suggests categories with AI for lines the hints miss", async ({ page }) => {
  await setUp(page, "ai-import");
  await page.goto("/en/import");
  await page.waitForLoadState("networkidle");
  const csv = "Date;Description;Amount\n01/11/2026;UBER *TRIP;-23,90\n02/11/2026;LOJA XPTO 77;-41,00\n";
  await page
    .getByLabel("Statement file")
    .setInputFiles({ name: "statement.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await page.getByTestId("import-mapping").getByRole("button", { name: "Continue" }).click();
  const review = page.getByTestId("import-review");
  const bakery = review.getByLabel("Category for LOJA XPTO 77");
  await expect(bakery).toHaveValue("");
  await review.getByTestId("import-ai-suggest").click();
  await expect(bakery).not.toHaveValue("");
  await expect(review.getByTestId("import-line").filter({ hasText: "LOJA XPTO 77" })).toContainText("Suggested by AI");
  // Lines with a category already are left alone.
  await expect(review.getByLabel("Category for UBER *TRIP").locator("option:checked")).toHaveText(
    "Transport › Ride-hailing",
  );
  await expect(review.getByTestId("import-ai-suggest")).toHaveCount(0);
});

test("assistant answers from tools, writes a checked summary and settings turn AI off", async ({ page }) => {
  test.setTimeout(90_000);
  await setUp(page, "ai-chat");
  await openQuickEntry(page);
  const sheet = page.getByTestId("quick-entry");
  for (const d of "1200") await sheet.getByRole("button", { name: d, exact: true }).click();
  await page.getByRole("button", { name: "Choose category" }).click();
  await page.getByRole("button", { name: "Groceries", exact: true }).click();
  await expect(page.getByText("Saved $12.00")).toBeVisible();

  await page.goto("/en/assistant");
  const chat = page.getByTestId("assistant-chat");
  await chat.getByRole("button", { name: "Where did most of our money go this month?" }).click();
  await expect(chat).toContainText("You spent $12.00 this month.");

  // An answer with a number no tool returned is refused, not shown.
  await chat.getByLabel("Your question").fill("invent a number");
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByRole("alert")).toHaveText("I couldn't answer that reliably. Try asking in another way.");
  await expect(chat).not.toContainText("987654");

  const summary = page.getByTestId("monthly-summary");
  await expect(summary).toContainText("Income $0.00, spending $12.00.");
  await summary.getByRole("button", { name: "Write a summary with AI" }).click();
  await expect(summary).toContainText("Spending was $12.00.");

  // The what-if numbers are computed in the app, with or without AI.
  const whatIf = page.getByTestId("what-if");
  await whatIf.getByLabel("Save more each month").fill("300");
  await expect(whatIf.getByTestId("what-if-12")).toHaveText("$3,600.00");
  await expect(page.getByTestId("ai-usage")).toContainText("tokens for your household");

  await page.goto("/en/settings/ai");
  await page.waitForLoadState("networkidle");
  const saved = page.waitForResponse((r) => r.request().method() === "POST" && r.url().includes("/settings/ai"));
  await page.getByRole("switch", { name: "Use AI features" }).click();
  expect((await saved).ok()).toBe(true);
  await expect(page.getByText("AI turned off.")).toBeVisible();

  await page.goto("/en/assistant");
  await expect(page.getByTestId("ai-status")).toContainText("AI is turned off for you");
  await expect(page.getByTestId("what-if")).toBeVisible();
  await openQuickEntry(page);
  // Typed or spoken notes are still read without the model (ADR-058); receipts need AI.
  await expect(page.getByTestId("entry-assist")).toContainText("Describe it or say it");
  await expect(page.getByRole("button", { name: "Read a receipt (photo or PDF)" })).toHaveCount(0);
});
