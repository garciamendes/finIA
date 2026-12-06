import { expect, test } from "@playwright/test";
import { createHousehold, signIn, uniqueEmail } from "./helpers";

// Runs against e2e/support/pluggy-stub.mjs (PLUGGY_API_URL) with BANK_SYNC_KEY set.
test("connect Pluggy, link a bank account and import its new lines", async ({ page }) => {
  await signIn(page, uniqueEmail("bank"));
  await createHousehold(page, "Bank home");

  await page.goto("/en/settings/bank");
  const form = page.getByTestId("bank-form");
  await form.getByLabel("Client ID").fill("e2e-client");
  await form.getByLabel("Client Secret").fill("wrong");
  await form.getByLabel("Item IDs").fill("item-e2e-0001");
  await form.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByText("Pluggy did not accept the Client ID and Secret.")).toBeVisible();

  await form.getByLabel("Client Secret").fill("e2e-secret");
  await form.getByRole("button", { name: "Connect" }).click();
  await expect(page.getByText("Connected to Pluggy")).toBeVisible();

  const accounts = page.getByTestId("bank-accounts");
  await expect(accounts.getByText("Banco Stub")).toBeVisible();
  await expect(accounts.getByText("Cartão Stub Black")).toBeVisible();
  await accounts.getByLabel(/Banco Stub/).selectOption({ index: 1 });
  await expect(page.getByText("Account linked")).toBeVisible();
  await expect(accounts.getByText("not synced yet")).toBeVisible();

  // The saved secret is not sent back to the page.
  await page.reload();
  await expect(page.getByTestId("bank-form").getByLabel("Client Secret")).toHaveValue("");
  expect(await page.content()).not.toContain("e2e-secret");

  await page.goto("/en/import");
  await page.getByTestId("import-from-bank").click();
  const review = page.getByTestId("import-review");
  // The pending line waits until the bank posts it.
  await expect(review.getByText("3 new · 0 possible duplicates · 0 already imported")).toBeVisible();
  await expect(review.getByLabel("Category for UBER *TRIP").locator("option:checked")).toHaveText(
    "Transport › Ride-hailing",
  );
  await page.getByTestId("import-submit").click();
  await expect(page.getByTestId("import-done")).toContainText("3 entries imported");

  // Fetching again finds the same lines already imported.
  await page.getByTestId("import-from-bank").click();
  await expect(review.getByText("0 new · 0 possible duplicates · 3 already imported")).toBeVisible();

  await page.goto("/en/transactions");
  await expect(page.getByText("PADARIA CENTRAL")).toBeVisible();
  await expect(page.getByText("MERCADO PENDENTE")).toHaveCount(0);
});
