import { expect, test } from "@playwright/test";
import { createHousehold, signIn, uniqueEmail } from "./helpers";

test("audit log: lists what happened and flags sensitive data without showing it", async ({ page }) => {
  await signIn(page, uniqueEmail("audit"));
  await createHousehold(page, "Casa Auditada");

  await page.goto("/en/settings");
  await page.getByRole("link", { name: /Audit log/ }).click();
  await expect(page).toHaveURL(/\/en\/settings\/activity$/);
  await expect(page.getByRole("heading", { name: "Audit log" })).toBeVisible();
  const rows = page.getByTestId("event-row");
  await expect(rows.filter({ hasText: "Signed in with e-mail code" })).toHaveCount(1);
  // Creating the household logged its rows; the name is sensitive, so it is flagged and hidden.
  const household = rows.filter({ hasText: "Household: created" });
  await expect(household).toHaveCount(1);
  await expect(household.getByTestId("event-sensitive")).toBeVisible();
  await expect(household).toContainText("Hidden sensitive data: name");

  await page.getByRole("link", { name: "Sign-in", exact: true }).click();
  await expect(page).toHaveURL(/c=auth/);
  await expect(rows.filter({ hasText: "Household: created" })).toHaveCount(0);
  await expect(rows.filter({ hasText: "Signed in with e-mail code" })).toHaveCount(1);
});
