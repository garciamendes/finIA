import { expect, test, type Page } from "@playwright/test";
import { chooseCategory, openQuickEntry, setUp, typeAmount } from "./helpers";

function daysFromNow(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

async function expense(page: Page, cents: string, description: string, days: number) {
  await openQuickEntry(page);
  await typeAmount(page, cents);
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByLabel("Description").fill(description);
  if (days) await page.getByTestId("quick-entry").getByLabel("Date").fill(daysFromNow(days));
  await chooseCategory(page, "Housing");
  await expect(page.getByText(/Saved/).first()).toBeVisible();
}

test("a scheduled bill waits for 'did you pay it?' and takes the proof", async ({ page }) => {
  test.setTimeout(60_000);
  await setUp(page, "payments");
  await expense(page, "10000", "Internet", 3);
  const row = page
    .getByRole("region", { name: "Scheduled" })
    .getByTestId("transaction-row")
    .filter({ hasText: "Internet" });
  await expect(async () => {
    await page.goto("/en/transactions");
    await expect(row).toHaveCount(1, { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(row).toContainText("To confirm");
  await row.click();
  await expect(page.getByTestId("payment-status")).toContainText("On the day we will ask if you paid it.");

  // Its day comes: still out of the balance until someone says it was paid.
  await page.waitForLoadState("networkidle");
  const date = page.getByLabel("Date", { exact: true });
  await date.fill(daysFromNow(0));
  await date.press("Enter");
  await expect(page.getByTestId("payment-status")).toContainText("Did you pay it?");
  await page.goto("/en");
  await expect(page.getByTestId("total-balance")).toHaveText("$0.00");
  const card = page.getByTestId("home-receipts");
  await expect(card).toContainText("Confirm what came due");
  await expect(card.getByTestId("receipt-row")).toContainText("Due today");
  await expect(card.getByTestId("receipt-row")).toContainText("−$100.00");
  // Not listed twice: "To pay this month" leaves it to the question.
  await expect(page.getByTestId("month-bills").getByText("Internet")).toHaveCount(0);

  await page.waitForLoadState("networkidle");
  await card.getByRole("button", { name: "Mark Internet as paid" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Amount paid").fill("95");
  await expect(sheet.getByText("$100.00 was expected.")).toBeVisible();
  await sheet.getByTestId("paid-proof-input").setInputFiles("public/icons/icon-192.png");
  await expect(sheet.getByTestId("paid-proof-name")).toHaveText("icon-192.png");
  await sheet.getByRole("button", { name: "Confirm payment" }).click();
  await expect(page.getByText("Payment confirmed with proof")).toBeVisible();
  await expect(page.getByTestId("total-balance")).toHaveText("-$95.00");
  await expect(page.getByTestId("home-receipts")).toHaveCount(0);
});

test("a bill that already counts can go back to 'not paid yet', and the push link opens the sheet", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await setUp(page, "payments-undo");
  await expense(page, "5000", "Gas", 0);
  await expect(page.getByTestId("total-balance")).toHaveText("-$50.00");
  await page.getByTestId("transaction-row").filter({ hasText: "Gas" }).first().click();
  await expect(page).toHaveURL(/\/en\/transactions\/[0-9a-f-]{36}$/);
  const url = page.url();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "I haven't paid yet" }).click();
  await expect(page.getByText("Done: it stays out of the balance until you confirm the payment.")).toBeVisible();
  await expect(page.getByTestId("payment-status")).toContainText("Did you pay it?");
  await page.goto("/en");
  await expect(page.getByTestId("total-balance")).toHaveText("$0.00");
  await expect(page.getByTestId("home-receipts")).toContainText("Gas");

  await page.goto(`${url}?pay=1`);
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Mark as paid" })).toBeVisible();
  await sheet.getByRole("button", { name: "Confirm payment" }).click();
  await expect(page.getByText("Marked as paid")).toBeVisible();
  await page.goto("/en");
  await expect(page.getByTestId("total-balance")).toHaveText("-$50.00");
});
