import { expect, test, type Page } from "@playwright/test";
import { chooseCategory, openQuickEntry, setUp, typeAmount } from "./helpers";

/** Ranges in the discreet highlight, and the text they cover. */
function hiddenTexts(page: Page) {
  return page.evaluate(() => {
    const h = (CSS as unknown as { highlights: Map<string, Iterable<Range>> }).highlights.get("discreet");
    return h ? [...h].map((r) => r.toString()) : [];
  });
}

test("discreet mode hides every amount and is remembered on the device", async ({ page }) => {
  await setUp(page, "discreet");
  await openQuickEntry(page);
  await typeAmount(page, "4250");
  await chooseCategory(page, "Groceries");
  await expect(page.getByText("Saved $42.50")).toBeVisible();
  await page.reload();

  const toggle = page.getByRole("button", { name: "Discreet mode" });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(await hiddenTexts(page)).toEqual([]);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toHaveAttribute("title", "Show amounts");
  await expect.poll(() => hiddenTexts(page)).toContain("$42.50");

  // Remembered across reloads and pages, hidden before the app hydrates.
  await page.goto("/en/transactions");
  await expect.poll(() => hiddenTexts(page)).toContain("$42.50");
  await expect(page.locator("html")).toHaveAttribute("data-discreet", "");

  // The amount being typed stays readable.
  await page.goto("/en");
  await openQuickEntry(page);
  await typeAmount(page, "999");
  await expect(page.getByTestId("quick-entry-amount")).toHaveText("−$9.99");
  expect(await hiddenTexts(page)).not.toContain("$9.99");
  await page.keyboard.press("Escape");

  await toggle.click();
  await expect(page.locator("html")).not.toHaveAttribute("data-discreet");
  expect(await hiddenTexts(page)).toEqual([]);
  await page.reload();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});
