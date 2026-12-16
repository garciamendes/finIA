import { expect, test } from "@playwright/test";
import { chooseCategory, joinAsMember, openQuickEntry, setUp, typeAmount } from "./helpers";

test("card installments, limit, bill and payment", async ({ page }) => {
  await setUp(page, "card");
  await page.goto("/en/accounts/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Name").fill("Green card");
  await page.getByLabel("Type").selectOption("credit_card");
  await page.getByLabel("Limit").fill("1000");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Account created")).toBeVisible();

  await page.goto("/en");
  await openQuickEntry(page);
  await page.getByTestId("quick-entry").getByRole("combobox").first().selectOption({ label: "Green card" });
  await typeAmount(page, "30000");
  await page.getByTestId("quick-entry-kind").getByText("Installments", { exact: true }).click();
  await page.getByLabel("Number of installments").selectOption("3");
  await chooseCategory(page, "Shopping");
  await expect(page.getByText("Saved $300.00 in 3 installments")).toBeVisible();
  // Only the installment dated today is in the history; the next ones are
  // part of the card's coming bills, not listed again on their own.
  await expect(page.getByTestId("transaction-row")).toHaveCount(1);
  await expect(page.getByTestId("transaction-row").first()).toContainText("1/3");

  await page.goto("/en/accounts");
  const card = page.getByTestId("account-row").filter({ hasText: "Green card" });
  // All three installments use the limit.
  await expect(card).toContainText("$700.00 available");
  await card.click();
  await page.getByRole("link", { name: "Card bills" }).click();
  await expect(page.getByRole("heading", { name: "Card bills" })).toBeVisible();
  await expect(page.getByTestId("invoice-total")).toHaveText("$100.00");
  await expect(page.getByTestId("invoice-status")).toHaveText("Open");
  await page.waitForLoadState("networkidle");
  // The bill is still open, so paying it is tucked under "Pay in advance".
  await page.getByText("Pay in advance").click();
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Payment recorded")).toBeVisible();
  // Still open (it can get more purchases until it closes), but nothing is left to pay.
  await expect(page.getByTestId("invoice-remaining")).toHaveText("$0.00");
  await expect(page.getByText("Pay in advance")).toHaveCount(0);
});

test("budget alert, repeating entry and recurring page", async ({ page }) => {
  await setUp(page, "budget");
  await page.goto("/en/budgets");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Edit budget for Groceries" }).click();
  await page.getByLabel("Monthly budget for Groceries").fill("50");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Budget saved")).toBeVisible();

  await page.goto("/en");
  await openQuickEntry(page);
  await typeAmount(page, "4500");
  await chooseCategory(page, "Groceries");
  await expect(page.getByText("Groceries is at 90% of this month's budget.")).toBeVisible();
  await expect(page.getByText("A budget needs attention")).toBeVisible();

  await openQuickEntry(page);
  await typeAmount(page, "1299");
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByLabel("Description").fill("Music app");
  await page.getByTestId("quick-entry-kind").getByText("Recurring", { exact: true }).click();
  await page.getByLabel("Repeat").selectOption("monthly");
  await chooseCategory(page, "Subscriptions");
  await expect(page.getByText("Saved $12.99 and set it to repeat")).toBeVisible();
  await expect(page.getByTestId("transaction-row").filter({ hasText: "Music app" })).toHaveCount(1);

  await page.goto("/en/recurring");
  const rule = page.getByRole("link", { name: /Music app/ }).last();
  await expect(rule).toContainText("Every month");
  await rule.click();
  await expect(page.getByRole("heading", { name: "Music app" })).toBeVisible();
  await expect(page.getByText(/1 entry posted/)).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Pause" }).click();
  await expect(page.getByText("Paused. Nothing will be posted until you resume.")).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(page.getByText("Resumed")).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page).toHaveURL(/\/en\/recurring$/);
  await expect(page.getByText("No recurring entries yet.", { exact: false })).toBeVisible();
});

test("split, settle up and private entries", async ({ page, browser }) => {
  await setUp(page, "split");
  const partner = await joinAsMember(browser, page);

  await page.goto("/en");
  await openQuickEntry(page);
  await typeAmount(page, "4000");
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByLabel("Description").fill("Dinner out");
  await page.getByRole("switch", { name: "Split equally" }).click();
  await chooseCategory(page, "Restaurants");
  await expect(page.getByTestId("transaction-row").filter({ hasText: "Dinner out" })).toHaveCount(1);

  await openQuickEntry(page);
  await typeAmount(page, "1000");
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByLabel("Description").fill("Surprise gift");
  await page.getByRole("switch", { name: "Only I see details" }).click();
  await chooseCategory(page, "Gifts & donations");
  await expect(page.getByTestId("transaction-row").filter({ hasText: "Surprise gift" })).toHaveCount(1);

  // The partner sees the split but not the private entry, only its amount in the total.
  await partner.page.goto("/en/transactions");
  await expect(partner.page.getByTestId("transaction-row").filter({ hasText: "Dinner out" })).toHaveCount(1);
  await expect(partner.page.getByTestId("transaction-row").filter({ hasText: "Surprise gift" })).toHaveCount(0);
  await partner.page.goto("/en");
  await expect(partner.page.getByTestId("total-balance")).toHaveText("-$50.00");

  await partner.page.goto("/en/splits");
  await expect(partner.page.getByText(/^You owe .* \$20\.00$/)).toBeAttached();
  await partner.page.waitForLoadState("networkidle");
  await partner.page.getByRole("button", { name: /^Settle up:/ }).click();
  await expect(partner.page.getByLabel("Amount paid")).toHaveValue("20.00");
  await partner.page.getByRole("button", { name: "Record payment" }).click();
  await expect(partner.page.getByText("Payment recorded")).toBeVisible();
  await expect(partner.page.getByText("Everyone is settled up.")).toBeVisible();

  await page.goto("/en/splits");
  await expect(page.getByText("Everyone is settled up.")).toBeVisible();
  await expect(page.getByText(/paid you \$20\.00$/)).toBeVisible();

  // Register a debt in one step: the partner owes 15.00 for lunch.
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Register a debt" }).click();
  await expect(page.getByRole("radio", { name: "Owes me" })).toBeChecked();
  await page.getByLabel("Amount").fill("15");
  await page.getByLabel("What for? (optional)").fill("Lunch");
  await expect(page.getByText(/will owe you \$15\.00$/)).toBeVisible();
  await page.getByRole("button", { name: "Register debt" }).click();
  await expect(page.getByText("Debt registered")).toBeVisible();
  await expect(page.getByText(/now owes you \$15\.00$/)).toBeVisible();
  await partner.page.goto("/en/splits");
  await expect(partner.page.getByText(/^You owe .* \$15\.00$/)).toBeAttached();

  // The partner marks it as paid with a proof of payment; both see it.
  await partner.page.waitForLoadState("networkidle");
  await partner.page.getByRole("button", { name: "Mark as paid" }).click();
  await expect(partner.page.getByText(/^You paid .* \$15\.00$/)).toBeVisible();
  await partner.page.getByLabel("Proof of payment (optional)").setInputFiles("public/icons/icon-192.png");
  await partner.page.getByRole("button", { name: "Confirm payment" }).click();
  await expect(partner.page.getByText("Debt marked as paid")).toBeVisible();
  await expect(partner.page.getByText(/^Paid on /)).toBeVisible();
  await page.goto("/en/splits");
  await expect(page.getByText("Everyone is settled up.")).toBeVisible();
  const proof = page.getByRole("link", { name: "View proof" }).first();
  await expect(proof).toBeVisible();
  const response = await page.request.get((await proof.getAttribute("href"))!);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/png");
  await partner.context.close();
});
