import { expect, test } from "@playwright/test";
import { chooseCategory, openQuickEntry, setUp, typeAmount } from "./helpers";

test("quick entry says how an expense is paid: installments, subscription or once", async ({ page }) => {
  await setUp(page, "kind");

  // Installments off a card (a carnê): the first is today, the next ones wait for "Did you pay it?".
  await openQuickEntry(page);
  await typeAmount(page, "30000");
  await expect(page.getByRole("radio", { name: "One-off" })).toBeChecked();
  await page.getByTestId("quick-entry-kind").getByText("Installments", { exact: true }).click();
  await page.getByLabel("Number of installments").selectOption("3");
  await expect(page.getByTestId("quick-entry-kind-hint")).toContainText("when you confirm you paid it");
  await chooseCategory(page, "Shopping");
  await expect(page.getByText("Saved $300.00 in 3 installments")).toBeVisible();
  await page.goto("/en/installments");
  const plan = page.getByTestId("installment-plan");
  await expect(plan.getByTestId("plan-progress")).toHaveText("1 of 3 paid");

  // A subscription is listed on Subscriptions from its first charge.
  await page.goto("/en");
  await openQuickEntry(page);
  await typeAmount(page, "3990");
  await page.getByTestId("quick-entry-kind").getByText("Subscription", { exact: true }).click();
  await expect(page.getByLabel("Billing day")).toBeVisible();
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByLabel("Description").fill("Gym");
  await chooseCategory(page, "Subscriptions");
  await expect(page.getByText("Subscription saved: $39.90 every month")).toBeVisible();
  await page.goto("/en/subscriptions");
  await expect(page.getByText("Gym").first()).toBeVisible();

  await page.goto("/en/recurring");
  await page.getByRole("link", { name: /Gym/ }).last().click();
  await expect(page.getByLabel("It is a subscription")).toBeChecked();

  // A one-off dated later says it waits for confirmation.
  await page.goto("/en");
  await openQuickEntry(page);
  await typeAmount(page, "5000");
  await page.getByTestId("quick-entry").getByLabel("Date").fill("2099-01-10");
  await expect(page.getByTestId("quick-entry-kind-hint")).toContainText("Future date");
});
