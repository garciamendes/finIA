import { expect, test, type Page } from "@playwright/test";
import { chooseCategory, openQuickEntry, setUp, typeAmount } from "./helpers";

function daysFromNow(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

/** Saves an income dated `days` ahead through quick entry and opens it. */
async function expectIncome(page: Page, cents: string, description: string, days: number) {
  await openQuickEntry(page);
  await page.getByTestId("quick-entry").getByText("Income", { exact: true }).click();
  await typeAmount(page, cents);
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByLabel("Description").fill(description);
  await page.getByTestId("quick-entry").getByLabel("Date").fill(daysFromNow(days));
  await chooseCategory(page, "Salary");
  await expect(page.getByText(/Saved/).first()).toBeVisible();
  const row = page
    .getByRole("region", { name: "Scheduled" })
    .getByTestId("transaction-row")
    .filter({ hasText: description });
  await expect(async () => {
    await page.goto("/en/transactions");
    await expect(row).toHaveCount(1, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(row).toContainText("To confirm");
  await row.click();
}

/** The day comes: move the expected income to today in the editor (it keeps waiting). */
async function arrivesToday(page: Page) {
  await page.waitForLoadState("networkidle");
  const date = page.getByLabel("Date", { exact: true });
  await date.fill(daysFromNow(0));
  // Submit from the field: the native date picker can sit over the Save button on small screens.
  await date.press("Enter");
  await expect(page.getByText("Did you receive it?").first()).toBeVisible();
}

test("expected income waits for 'did you receive it?' and takes the proof", async ({ page }) => {
  test.setTimeout(60_000);
  await setUp(page, "receipts");
  await expectIncome(page, "500000", "Paycheck", 5);
  await expect(page.getByTestId("receipt-status")).toContainText("Expected income");
  await arrivesToday(page);

  // Its day came, but it is not in the balance until someone confirms it.
  await page.goto("/en");
  await expect(page.getByTestId("total-balance")).toHaveText("$0.00");
  const card = page.getByTestId("home-receipts");
  await expect(card).toContainText("Did you receive this income?");
  await expect(card.getByTestId("receipt-row")).toContainText("Expected today");
  await expect(card.getByTestId("receipt-row")).toContainText("+$5,000.00");
  // Still expected: it counts in "to receive" this month.
  await expect(page.getByText("plus $5,000.00 coming in")).toBeVisible();
  await expect(page.getByTestId("month-left")).toHaveText("$5,000.00");

  // "Not yet" hides it on this device for today.
  await card.getByRole("button", { name: "Not yet" }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("home-receipts")).toHaveCount(0);

  // The notification opens the entry with the sheet already up.
  await page.goto("/en/transactions");
  await page.getByTestId("transaction-row").filter({ hasText: "Paycheck" }).first().click();
  await expect(page).toHaveURL(/\/en\/transactions\/[0-9a-f-]{36}$/);
  await page.goto(`${page.url()}?receive=1`);
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Confirm receipt" })).toBeVisible();
  await expect(sheet.getByLabel("When did it arrive?")).toHaveValue(daysFromNow(0));
  await sheet.getByLabel("Amount received").fill("4800");
  await expect(sheet.getByText("$5,000.00 was expected.")).toBeVisible();
  await sheet.getByTestId("receipt-proof-input").setInputFiles("public/icons/icon-192.png");
  await expect(sheet.getByTestId("receipt-proof-name")).toHaveText("icon-192.png");
  await sheet.getByRole("button", { name: "Confirm receipt" }).click();
  await expect(page.getByText("Receipt confirmed with proof. It now counts in the balance.")).toBeVisible();
  await expect(page.getByTestId("receipt-status")).toHaveCount(0);
  await expect(page.getByText("icon-192.png")).toBeVisible();
  await expect(page.getByTestId("history-row").first()).toContainText("receipt");

  await page.goto("/en");
  await expect(page.getByTestId("total-balance")).toHaveText("$4,800.00");
  await expect(page.getByTestId("home-receipts")).toHaveCount(0);
});

test("confirm from the home page, or say it won't come", async ({ page }) => {
  await setUp(page, "receipts-home");
  await expectIncome(page, "120000", "Freelance", 3);
  await arrivesToday(page);
  await page.goto("/en");
  const card = page.getByTestId("home-receipts");
  await page.waitForLoadState("networkidle");
  await card.getByRole("button", { name: "Confirm I received Freelance" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "Confirm receipt" }).click();
  await expect(page.getByText("Receipt confirmed. It now counts in the balance.")).toBeVisible();
  await expect(page.getByTestId("total-balance")).toHaveText("$1,200.00");
  await expect(page.getByTestId("home-receipts")).toHaveCount(0);

  await expectIncome(page, "30000", "Refund", 2);
  await arrivesToday(page);
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Won't receive it" }).click();
  await expect(page.getByText("Income removed")).toBeVisible();
  await page.goto("/en");
  await expect(page.getByTestId("home-receipts")).toHaveCount(0);
  await expect(page.getByTestId("total-balance")).toHaveText("$1,200.00");
});

test("a recurring income can skip the question", async ({ page }) => {
  await setUp(page, "receipts-rule");
  await page.goto("/en/recurring/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Type").selectOption("income");
  await expect(page.getByLabel("Ask if I received it")).toBeChecked();
  await page.getByLabel("Ask if I received it").click();
  await page.getByLabel("Amount").fill("3000");
  await page.getByLabel("Description").fill("Salary");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/recurring$/);
  await page
    .getByRole("link", { name: /Salary/ })
    .last()
    .click();
  await expect(page.getByLabel("Ask if I received it")).not.toBeChecked();
});

test("an income that already counts can go back to 'not received yet'", async ({ page }) => {
  await setUp(page, "receipts-undo");
  await openQuickEntry(page);
  await page.getByTestId("quick-entry").getByText("Income", { exact: true }).click();
  await typeAmount(page, "40000");
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByLabel("Description").fill("From dad");
  await chooseCategory(page, "Salary");
  await expect(page.getByTestId("total-balance")).toHaveText("$400.00");

  await page.getByTestId("transaction-row").filter({ hasText: "From dad" }).first().click();
  await expect(page.getByTestId("received-status")).toContainText("Received");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Not received yet" }).click();
  await expect(page.getByText("Done: it stays out of the balance until you confirm it arrived.")).toBeVisible();
  await expect(page.getByTestId("receipt-status")).toContainText("Did you receive it?");

  await page.goto("/en");
  await expect(page.getByTestId("total-balance")).toHaveText("$0.00");
  await expect(page.getByTestId("home-receipts")).toContainText("From dad");
});
