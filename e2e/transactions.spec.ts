import { expect, test, type Page } from "@playwright/test";
import { createHousehold, signIn, uniqueEmail } from "./helpers";

async function openQuickEntry(page: Page) {
  await page.getByRole("button", { name: /^Add( transaction)?$/ }).click();
  await expect(page.getByTestId("quick-entry")).toBeVisible();
}

async function typeAmount(page: Page, digits: string) {
  const sheet = page.getByTestId("quick-entry");
  for (const d of digits) await sheet.getByRole("button", { name: d, exact: true }).click();
}

async function setUp(page: Page, name: string) {
  await signIn(page, uniqueEmail(name));
  await createHousehold(page, `${name} home`);
  await page.goto("/en");
}

test("quick entry: keypad, category, save and undo", async ({ page }) => {
  await setUp(page, "quick");

  await openQuickEntry(page);
  await typeAmount(page, "4590");
  await expect(page.getByTestId("quick-entry-amount")).toHaveText("−$45.90");
  await page.getByRole("button", { name: "Choose category" }).click();
  await page.getByRole("button", { name: "Groceries" }).click();
  await expect(page.getByText("Saved $45.90")).toBeVisible();
  await expect(page.getByTestId("transaction-row").first()).toContainText("Groceries");
  await expect(page.getByTestId("total-balance")).toHaveText("-$45.90");

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Entry removed")).toBeVisible();
  await expect(page.getByTestId("transaction-row")).toHaveCount(0);
  await expect(page.getByTestId("total-balance")).toHaveText("$0.00");

  // Income with details, then a transfer to a new account.
  await openQuickEntry(page);
  await page.getByTestId("quick-entry").getByText("Income", { exact: true }).click();
  await typeAmount(page, "300000");
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByLabel("Description").fill("Paycheck");
  await page.getByLabel("Tags").fill("work");
  await page.getByRole("button", { name: "Choose category" }).click();
  await page.getByRole("button", { name: "Salary" }).click();
  await expect(page.getByTestId("transaction-row").first()).toContainText("Paycheck");
  await expect(page.getByTestId("total-balance")).toHaveText("$3,000.00");
});

test("offline entries are queued and synced when back online", async ({ page, context }) => {
  await setUp(page, "offline");
  await context.setOffline(true);
  await openQuickEntry(page);
  await typeAmount(page, "1250");
  await page.getByRole("button", { name: "Choose category" }).click();
  await page.getByRole("button", { name: "Restaurants" }).click();
  await expect(page.getByText(/Saved offline: /)).toBeVisible();
  await expect(page.getByTestId("pending-row")).toHaveCount(1);

  await context.setOffline(false);
  await expect(page.getByText("1 entry synced")).toBeVisible();
  await expect(page.getByTestId("pending-row")).toHaveCount(0);
  await expect(page.getByTestId("transaction-row").first()).toContainText("Restaurants");
});

test("edit, tags, receipt, history, search and filters", async ({ page }) => {
  await setUp(page, "editor");
  for (const [digits, category] of [
    ["1999", "Groceries"],
    ["5000", "Restaurants"],
  ] as const) {
    await openQuickEntry(page);
    await typeAmount(page, digits);
    await page.getByRole("button", { name: "Choose category" }).click();
    await page.getByRole("button", { name: category }).click();
    await expect(page.getByTestId("transaction-row").filter({ hasText: category })).toHaveCount(1);
  }

  await page.goto("/en/transactions");
  await page.getByTestId("transaction-row").filter({ hasText: "Groceries" }).click();
  await expect(page.getByRole("heading", { name: "Transaction" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Amount").fill("25.50");
  await page.getByLabel("Description").fill("Farmers market");
  await page.getByLabel("Tags").fill("weekend");
  await page.getByLabel("Tags").press("Tab"); // close the native suggestion popup
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Transaction updated")).toBeVisible();
  await expect(page.getByTestId("history-row").first()).toContainText("Edited by");
  await expect(page.getByTestId("history-row").first()).toContainText("amount");

  // 1x1 PNG receipt.
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  );
  await page.locator("#attachment-input").setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: png });
  await expect(page.getByText("Receipt added")).toBeVisible();
  await expect(page.getByTestId("attachment")).toHaveCount(1);
  const image = page.getByTestId("attachment").locator("img");
  await expect(image).toHaveJSProperty("complete", true);
  expect(await image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);

  // A file that only claims to be an image is rejected.
  await page
    .locator("#attachment-input")
    .setInputFiles({ name: "x.png", mimeType: "image/png", buffer: Buffer.from("<svg></svg>") });
  await expect(page.getByText("Use a photo (JPG, PNG, WebP, HEIC) or a PDF.")).toBeVisible();

  await page.goto("/en/transactions");
  await page.getByLabel("Search transactions").fill("farmers");
  await expect(page).toHaveURL(/q=farmers/);
  await expect(page.getByTestId("transaction-row")).toHaveCount(1);
  await expect(page.getByTestId("transaction-row")).toContainText("#weekend");

  await page.getByLabel("Search transactions").fill("");
  await expect(page).not.toHaveURL(/q=/);
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByLabel("Minimum").fill("30");
  await page.getByRole("button", { name: "Show results" }).click();
  await expect(page).toHaveURL(/min=3000/);
  await expect(page.getByTestId("transaction-row")).toHaveCount(1);
  await expect(page.getByTestId("transaction-row")).toContainText("Restaurants");

  // Delete with undo from the detail page.
  await page.getByTestId("transaction-row").click();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/en\/transactions$/);
  await expect(page.getByTestId("transaction-row").filter({ hasText: "Restaurants" })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Transaction restored")).toBeVisible();
  await expect(page.getByTestId("transaction-row").filter({ hasText: "Restaurants" })).toHaveCount(1);
});

test("accounts and categories", async ({ page }) => {
  await setUp(page, "accounts");
  await page.goto("/en/accounts/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Name").fill("Blue card");
  await page.getByLabel("Type").selectOption("credit_card");
  await page.getByLabel("Closing day").selectOption("5");
  await page.getByLabel("Limit").fill("2000");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Account created")).toBeVisible();
  await expect(page.getByTestId("account-row").filter({ hasText: "Blue card" })).toContainText("Credit card");

  await page.goto("/en/categories");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "New" }).click();
  await page.getByLabel("Name").fill("Coffee");
  // The radio itself is visually hidden; users tap the tile (its label).
  const coffee = page.getByRole("radio", { name: "coffee", exact: true });
  await coffee.locator("..").click();
  await expect(coffee).toBeChecked();
  await page.getByRole("button", { name: "Create category" }).click();
  await expect(page.getByText("Category created")).toBeVisible();
  await expect(page.getByTestId("category-row").filter({ hasText: "Coffee" })).toHaveCount(1);

  await page.goto("/en");
  await openQuickEntry(page);
  await page.getByTestId("quick-entry").getByRole("combobox").first().selectOption({ label: "Blue card" });
  await typeAmount(page, "890");
  await page.getByRole("button", { name: "Choose category" }).click();
  await page.getByRole("button", { name: "Coffee" }).click();
  await expect(page.getByTestId("transaction-row").first()).toContainText("Blue card");
});

test("mark an expense as paid, in or outside the wallet", async ({ page }) => {
  await setUp(page, "paid");
  await openQuickEntry(page);
  await typeAmount(page, "12000");
  await page.getByRole("button", { name: "Choose category" }).click();
  await page.getByRole("button", { name: "Groceries" }).click();
  await expect(page.getByTestId("total-balance")).toHaveText("-$120.00");

  await page.getByTestId("transaction-row").first().click();
  await expect(page.getByText("Not paid yet")).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Mark as paid" }).click();
  await expect(page.getByText("Take $120.00 out of the wallet?")).toBeVisible();
  // Already counted in the balance: deducting keeps it, paying outside gives it back.
  await expect(page.getByText(/stays -\$120\.00/)).toBeVisible();
  await page.getByText("No, just mark as paid").click();
  await expect(page.getByText(/-\$120\.00 → \$0\.00/)).toBeVisible();
  await page.getByRole("button", { name: "Confirm payment" }).click();
  await expect(page.getByText("Marked as paid")).toBeVisible();
  await expect(page.getByText("Paid outside the wallet: balance unchanged")).toBeVisible();
  await expect(page.getByTestId("history-row").first()).toContainText("payment");

  await page.goto("/en");
  await expect(page.getByTestId("total-balance")).toHaveText("$0.00");

  await page.getByTestId("transaction-row").first().click();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Payment unmarked")).toBeVisible();
  await expect(page.getByText("Not paid yet")).toBeVisible();
  await page.goto("/en");
  await expect(page.getByTestId("total-balance")).toHaveText("-$120.00");
});
