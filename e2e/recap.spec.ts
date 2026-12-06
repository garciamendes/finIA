import { expect, test } from "@playwright/test";
import { chooseCategory, createHousehold, openQuickEntry, signIn, typeAmount, uniqueEmail } from "./helpers";

test("the year in review walks through the year's cards", async ({ page }) => {
  await signIn(page, uniqueEmail("recap"));
  await createHousehold(page, "Recap home");

  // An empty year has nothing to show yet.
  await page.goto("/en/recap");
  await expect(page.getByRole("heading", { name: "Year in review", level: 1 })).toBeVisible();
  await expect(page.getByText(/Nothing to look back on in \d{4} yet/)).toBeVisible();

  // One expense today is enough for a recap of the running year.
  await page.goto("/en");
  await openQuickEntry(page);
  await typeAmount(page, "4590");
  await chooseCategory(page, "Groceries");
  await expect(page.getByText("Saved $45.90")).toBeVisible();

  const year = new Date().getFullYear();
  await page.goto(`/en/recap?year=${year}`);
  const recap = page.getByTestId("recap");
  await expect(page.getByTestId("recap-slide-intro")).toBeVisible();
  await expect(page.getByTestId("recap-slide-intro")).toContainText("1 entry logged");
  await expect(recap.getByText(/^1 of \d$/)).toBeVisible();

  // Tap the right side: money in and out.
  await page.getByTestId("recap-slide-intro").click({ position: { x: 300, y: 300 } });
  await expect(page.getByTestId("recap-slide-money")).toBeVisible();
  await expect(page.getByTestId("recap-slide-money")).toContainText("More went out than came in, by");
  await expect(page.getByTestId("recap-slide-money")).toContainText("$45.90");

  // The next button and the keyboard move too.
  await page.getByRole("button", { name: "Next card" }).click();
  await expect(page.getByTestId("recap-slide-categories")).toContainText("Groceries");
  await expect(page.getByTestId("recap-slide-categories")).toContainText("100% of all spending");
  await page.getByRole("button", { name: "Previous card" }).click();
  await expect(page.getByTestId("recap-slide-money")).toBeVisible();

  // Jump to the last card: the year in one line, with a way to start over.
  const steps = recap.getByRole("group", { name: "Go to card" }).getByRole("button");
  await steps.last().click();
  await expect(page.getByTestId("recap-slide-outro")).toContainText("A promising start");
  await page.getByRole("button", { name: "Watch again" }).click();
  await expect(page.getByTestId("recap-slide-intro")).toBeVisible();

  // It is listed under More.
  await page.goto("/en/more");
  await page.getByRole("link", { name: "Year in review" }).click();
  await expect(page).toHaveURL(/\/en\/recap$/);
});
