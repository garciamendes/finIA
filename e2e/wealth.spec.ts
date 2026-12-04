import { expect, test, type Page } from "@playwright/test";
import { createHousehold, signIn, uniqueEmail } from "./helpers";

async function setUp(page: Page, name: string) {
  await signIn(page, uniqueEmail(name));
  await createHousehold(page, `${name} home`);
}

test("track an investment by hand and see it in the net worth", async ({ page }) => {
  await setUp(page, "wealth");
  await page.goto("/en/wealth");
  await expect(page.getByRole("heading", { name: "Net worth", level: 1 })).toBeVisible();
  await expect(page.getByText("No investments yet")).toBeVisible();

  // Add one worth 1,000 today, with 800 put in.
  await page.getByRole("link", { name: "New investment" }).first().click();
  await expect(page).toHaveURL(/\/en\/wealth\/new$/);
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Name").fill("Treasury 2029");
  await page.getByLabel("Type").selectOption("fixed_income");
  await page.getByLabel("Worth today").fill("1000");
  await page.getByLabel("Invested so far").fill("800");
  await page.getByRole("button", { name: "Add investment" }).click();
  await expect(page.getByText("Investment added")).toBeVisible();
  await expect(page).toHaveURL(/\/en\/wealth\/[0-9a-f-]{36}$/);
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("investment-value")).toContainText("1,000.00");
  await expect(page.getByTestId("investment-gain")).toContainText("+$200.00 (+25%)");

  // Put in 500 more: the new value is suggested from the last one.
  await page.getByRole("radio", { name: "Put in" }).click();
  await page.getByLabel("Amount put in").fill("500");
  await expect(page.getByLabel("Worth now")).toHaveValue("1500.00");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByText("Now worth $1,500.00")).toBeVisible();
  await expect(page.getByTestId("investment-value")).toContainText("1,500.00");
  await expect(page.getByTestId("investment-entry")).toHaveCount(2);

  // Only the value changed: a gain.
  await page.getByLabel("Worth now").fill("1650");
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByText("Now worth $1,650.00")).toBeVisible();
  await expect(page.getByTestId("investment-gain")).toContainText("+$350.00");

  // The net worth page adds it to the accounts.
  await page.goto("/en/wealth");
  await expect(page.getByTestId("net-worth-investments")).toContainText("1,650.00");
  await expect(page.getByTestId("net-worth-total")).toContainText("1,650.00");
  await expect(page.getByTestId("investment-row")).toContainText("Treasury 2029");

  // Archived investments leave the net worth.
  await page.getByTestId("investment-row").click();
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("Investment archived")).toBeVisible();
  await page.goto("/en/wealth");
  await expect(page.getByTestId("net-worth-investments")).toContainText("0.00");
  await expect(page.getByText("1 archived investment")).toBeVisible();
});
