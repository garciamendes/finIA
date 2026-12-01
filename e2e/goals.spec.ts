import { expect, test, type Page } from "@playwright/test";
import { createHousehold, signIn, uniqueEmail } from "./helpers";

async function setUp(page: Page, name: string) {
  await signIn(page, uniqueEmail(name));
  await createHousehold(page, `${name} home`);
}

test("create a goal, contribute, withdraw and celebrate completion", async ({ page }) => {
  await setUp(page, "goals");
  await page.goto("/en/goals/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Name").fill("New bike");
  await page.getByLabel("Target amount").fill("500");
  await page.getByRole("button", { name: "Create goal" }).click();
  await expect(page.getByText("Goal created")).toBeVisible();
  await expect(page).toHaveURL(/\/en\/goals\/[0-9a-f-]{36}$/);
  await page.waitForLoadState("networkidle");

  // First contribution.
  await page.getByLabel("Amount", { exact: true }).fill("200");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  await expect(page.getByText("added")).toBeVisible();
  await expect(page.getByTestId("goal-saved")).toContainText("200");
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "40");
  await expect(page.getByTestId("contribution-row")).toHaveCount(1);

  // A withdrawal larger than the saved amount is blocked.
  await page.getByRole("radio", { name: "Withdraw" }).click();
  await page.getByLabel("Amount", { exact: true }).fill("300");
  await expect(page.getByText("You can withdraw at most")).toBeVisible();
  await expect(page.getByRole("button", { name: "Withdraw", exact: true }).last()).toBeDisabled();

  // Reaching the target celebrates.
  await page.getByRole("radio", { name: "Add" }).click();
  await page.getByLabel("Amount", { exact: true }).fill("300");
  await page.getByRole("button", { name: "Add", exact: true }).last().click();
  const dialog = page.getByRole("dialog", { name: "Goal reached!" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Completed").first()).toBeVisible();

  // The list shows it as completed with full progress.
  await page.goto("/en/goals");
  const card = page.getByTestId("goal-card").filter({ hasText: "New bike" });
  await expect(card).toContainText("Completed");
  await expect(card.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
});

test("dashboard and insights page render for a new household", async ({ page }) => {
  await setUp(page, "insights");
  await page.goto("/en/insights");
  await expect(page.getByRole("heading", { name: "Insights", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Action plan" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Balance forecast" })).toBeVisible();
  await page.goto("/en");
  await expect(page.getByTestId("total-balance")).toBeVisible();
});
