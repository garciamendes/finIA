import { expect, test } from "@playwright/test";
import { chooseCategory, openQuickEntry, setUp, typeAmount } from "./helpers";

test("installment purchases page shows what is left and when it ends", async ({ page }) => {
  await setUp(page, "parcelas");
  await page.goto("/en/installments");
  await expect(page.getByRole("heading", { name: "No installment purchases" })).toBeVisible();

  await page.goto("/en/accounts/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Name").fill("Blue card");
  await page.getByLabel("Type").selectOption("credit_card");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Account created")).toBeVisible();

  await page.goto("/en");
  await openQuickEntry(page);
  await page.getByTestId("quick-entry").getByRole("combobox").first().selectOption({ label: "Blue card" });
  await typeAmount(page, "30000");
  await page.getByTestId("quick-entry-kind").getByText("Installments", { exact: true }).click();
  await page.getByLabel("Number of installments").selectOption("3");
  await chooseCategory(page, "Shopping");
  await expect(page.getByText("Saved $300.00 in 3 installments")).toBeVisible();

  await page.goto("/en/more");
  await page.getByRole("link", { name: "Installment purchases" }).click();
  await expect(page.getByRole("heading", { name: "Installment purchases", level: 1 })).toBeVisible();
  // The first bill is not due yet, so nothing counts as paid.
  await expect(page.getByTestId("installments-remaining")).toHaveText("$300.00");
  const plan = page.getByTestId("installment-plan");
  await expect(plan).toHaveCount(1);
  await expect(plan).toContainText("Blue card");
  await expect(plan.getByTestId("plan-progress")).toHaveText("0 of 3 paid");
  await expect(plan).toContainText("3 installments left");
  // Three bills ahead (plus this month, depending on the card closing day).
  await expect(page.getByTestId("installments-month").filter({ hasText: "$100.00" })).toHaveCount(3);
  await expect(page.getByTestId("installments-month").last()).toContainText("Ends: Shopping");

  // The plan opens its next installment, whose badge leads back here.
  await plan.getByRole("link").click();
  await page.getByRole("link", { name: /Installment 1 of 3/ }).click();
  await expect(page).toHaveURL(/\/en\/installments$/);
});
