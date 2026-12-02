import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createHousehold, signIn, uniqueEmail } from "./helpers";

const fixture = (name: string) => path.join(__dirname, "fixtures", name);

async function setUp(page: Page, name: string) {
  await signIn(page, uniqueEmail(name));
  await createHousehold(page, `${name} home`);
}

async function chooseFile(page: Page, file: string) {
  await page.goto("/en/import");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Statement file").setInputFiles(fixture(file));
}

test("import a CSV statement, skip re-imports, catch duplicates and undo", async ({ page }) => {
  await setUp(page, "import");

  // CSV (Windows-1252, ";" and decimal comma): columns are guessed.
  await chooseFile(page, "statement.csv");
  const mapping = page.getByTestId("import-mapping");
  await expect(mapping).toBeVisible();
  await expect(mapping.getByText("3 lines read")).toBeVisible();
  await mapping.getByRole("button", { name: "Continue" }).click();

  const review = page.getByTestId("import-review");
  await expect(review.getByText("3 new · 0 possible duplicates · 0 already imported")).toBeVisible();
  // Built-in hints suggest categories for a first import.
  await expect(review.getByLabel("Category for UBER *TRIP")).toHaveValue(/.+/);
  await expect(review.getByLabel("Category for UBER *TRIP").locator("option:checked")).toHaveText(
    "Transport › Ride-hailing",
  );
  await expect(review.getByLabel("Category for SALARIO EMPRESA").locator("option:checked")).toHaveText("Salary");
  await review.getByLabel("Category for PADARIA CENTRAL").selectOption({ label: "Restaurants" });
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("import-done")).toContainText("3 entries imported");

  await page.goto("/en/transactions");
  await expect(page.getByText("PADARIA CENTRAL")).toBeVisible();
  await expect(page.getByText("Descrição")).toHaveCount(0);

  // The same file again: everything is already there.
  await chooseFile(page, "statement.csv");
  await page.getByTestId("import-mapping").getByRole("button", { name: "Continue" }).click();
  await expect(review.getByText("0 new · 0 possible duplicates · 3 already imported")).toBeVisible();
  await expect(page.getByTestId("import-submit")).toBeDisabled();

  // OFX: the bakery on 11/05 matches the CSV one on 11/02 (same amount, 3 days apart),
  // and the category chosen for it last time is suggested again.
  await chooseFile(page, "statement.ofx");
  await expect(review.getByText("1 new · 1 possible duplicates · 0 already imported")).toBeVisible();
  const lines = review.getByTestId("import-line");
  await expect(lines.filter({ hasText: "PADARIA CENTRAL" })).toContainText("Possible duplicate");
  await expect(lines.filter({ hasText: "PADARIA CENTRAL" }).getByRole("checkbox")).not.toBeChecked();
  await expect(review.getByLabel("Category for PADARIA CENTRAL").locator("option:checked")).toHaveText("Restaurants");
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("import-done")).toContainText("1 entry imported");

  // Undo the OFX import from the history.
  await page.reload();
  const latest = page.getByTestId("import-batch").first();
  await expect(latest).toContainText("statement.ofx");
  await latest.getByRole("button", { name: "Undo import" }).click();
  await expect(page.getByText("1 entry removed")).toBeVisible();
  await expect(page.getByTestId("import-batch").first()).toContainText("Undone");
});

test("export entries as CSV and a JSON backup", async ({ page }) => {
  await setUp(page, "export");
  await chooseFile(page, "statement.csv");
  await page.getByTestId("import-mapping").getByRole("button", { name: "Continue" }).click();
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("import-done")).toBeVisible();

  await page.goto("/en/settings/data");
  const [csvDownload] = await Promise.all([page.waitForEvent("download"), page.getByTestId("export-csv").click()]);
  const csv = readFileSync(await csvDownload.path(), "utf8");
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  const [header, ...rows] = csv.slice(1).trim().split("\r\n");
  expect(header).toBe(
    "Date,Type,Amount,Currency,Account,To account,Category,Description,Notes,Tags,Added by,Installment",
  );
  expect(rows).toHaveLength(3);
  expect(rows[0]).toMatch(/^2026-11-01,Expense,-23\.90,\w{3},Main account,,Transport › Ride-hailing,UBER \*TRIP,/);

  const [backupDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-backup").click(),
  ]);
  const backup = JSON.parse(readFileSync(await backupDownload.path(), "utf8"));
  expect(backup.format).toBe("byemoney-backup");
  expect(backup.household.name).toBe("export home");
  expect(backup.tables.transactions).toHaveLength(3);
  expect(backup.tables.import_batches).toHaveLength(1);

  await page.goto("/en/household/activity");
  await expect(page.getByText(/exported data/).first()).toBeVisible();
});

test("notification preferences are saved", async ({ page }) => {
  await setUp(page, "notify");
  await page.goto("/en/settings/notifications");
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("push-status")).toBeVisible();
  const budgets = page.getByRole("switch", { name: "Budget alerts" });
  await expect(budgets).toHaveAttribute("aria-checked", "true");
  // Wait for the Server Action that saves the change before reloading.
  const saved = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().includes("/settings/notifications"),
  );
  await budgets.click();
  await expect(budgets).toHaveAttribute("aria-checked", "false");
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole("switch", { name: "Budget alerts" })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByRole("switch", { name: "Upcoming bills" })).toHaveAttribute("aria-checked", "true");
});
