import { expect, test } from "@playwright/test";
import { chooseCategory, openQuickEntry, setUp, typeAmount } from "./helpers";

test("a running tab adds up its purchases and is paid in one go", async ({ page }) => {
  await setUp(page, "padaria");
  await page.goto("/en/more");
  await page.getByRole("link", { name: "Running tabs" }).click();
  await expect(page.getByRole("heading", { name: "No running tabs yet" })).toBeVisible();

  // Start the bakery tab with the first purchase.
  await page.getByRole("button", { name: "New tab" }).click();
  const form = page.getByTestId("tab-new-form");
  await form.getByLabel("Where").fill("Bakery");
  await form.getByLabel("First purchase").fill("12.50");
  await form.getByLabel("What was it").fill("Bread");
  await form.getByRole("button", { name: "Start tab" }).click();
  await expect(page.getByText("Bakery tab started")).toBeVisible();

  const tab = page.getByTestId("tab-card");
  await expect(tab.getByTestId("tab-total")).toHaveText("$12.50");

  // Two more purchases: the total adds up by itself.
  await tab.getByRole("button", { name: "Note a purchase" }).click();
  await tab.getByLabel("Amount").fill("8");
  await tab.getByLabel("What was it").fill("Milk");
  await tab.getByRole("button", { name: "Add to the tab" }).click();
  await expect(page.getByText("$8.00 noted. Total: $20.50")).toBeVisible();
  await expect(tab.getByTestId("tab-total")).toHaveText("$20.50");

  // The home page shows the tab and adds to it from a sheet.
  await page.goto("/en");
  const home = page.getByTestId("home-tabs");
  await expect(home).toContainText("Bakery");
  await expect(home).toContainText("$20.50");
  await home.getByRole("button", { name: "Add a purchase to Bakery" }).click();
  await page.getByRole("dialog").getByLabel("Amount").fill("4.5");
  await page.getByRole("dialog").getByRole("button", { name: "Add to the tab" }).click();
  await expect(page.getByText("$4.50 noted. Total: $25.00")).toBeVisible();
  await expect(home).toContainText("$25.00");

  // Removing a purchase lowers the total.
  await page.goto("/en/tabs");
  await expect(tab.getByTestId("tab-items").getByRole("listitem")).toHaveCount(3);
  await tab.getByRole("button", { name: "Remove the purchase of $4.50" }).click();
  await expect(page.getByText("Purchase removed")).toBeVisible();
  await expect(tab.getByTestId("tab-total")).toHaveText("$20.50");

  // The entry shows the purchases; its amount cannot be typed in.
  await tab.getByRole("link", { name: "Bakery" }).click();
  await expect(page.getByText("Purchases on this tab")).toBeVisible();
  await expect(page.getByLabel("Amount", { exact: true })).toHaveAttribute("readonly", "");

  // Pay it at the end of the month: it moves to "Paid recently" and offers next month's.
  await page.goto("/en/tabs");
  await tab.getByRole("button", { name: "Mark Bakery as paid" }).click();
  await expect(page.getByText("Take $20.50 out of the wallet?")).toBeVisible();
  await page.getByRole("button", { name: "Confirm payment" }).click();
  await expect(page.getByRole("heading", { name: "Paid recently" })).toBeVisible();
  await expect(tab).toContainText("Paid. New purchases go on next month's tab.");
  await expect(tab.getByRole("button", { name: "Note a purchase" })).toHaveCount(0);
  await page.getByRole("button", { name: "Start next month's" }).click();
  await expect(page.getByTestId("tab-new-form").getByLabel("Where")).toHaveValue("Bakery");
});

test("an expense typed in before becomes a running tab", async ({ page }) => {
  await setUp(page, "conta-antiga");
  await page.goto("/en");
  await openQuickEntry(page);
  await typeAmount(page, "3000");
  await chooseCategory(page, "Groceries");
  await expect(page.getByText(/Saved \$30\.00/)).toBeVisible();

  await page.goto("/en/transactions");
  await page
    .getByRole("link", { name: /\$30\.00/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Note purchases on this entry" }).click();
  await expect(page.getByText("Now a running tab.")).toBeVisible();
  await expect(page.getByText("Purchases on this tab")).toBeVisible();
  await page.getByRole("button", { name: "Note a purchase" }).click();
  await page.getByTestId("tab-add-form").getByLabel("Amount").fill("7");
  await page.getByRole("button", { name: "Add to the tab" }).click();
  await expect(page.getByText("$7.00 noted. Total: $37.00")).toBeVisible();
  await expect(page.getByLabel("Amount", { exact: true })).toHaveValue(/37/);
});
