import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { chooseCategory, openQuickEntry, setUp, typeAmount } from "./helpers";

/**
 * Automated WCAG 2.1 A/AA scan (axe-core) of every main screen, in light and
 * dark mode. It catches missing names, contrast, landmarks and ARIA misuse; the
 * manual checks (screen reader pass, focus order, zoom) are in docs/OPERATIONS.md.
 */
const SCREENS = [
  "/en",
  "/en/transactions",
  "/en/accounts",
  "/en/categories",
  "/en/budgets",
  "/en/recurring",
  "/en/splits",
  "/en/wallet",
  "/en/installments",
  "/en/insights",
  "/en/goals",
  "/en/import",
  "/en/household",
  "/en/notices",
  "/en/more",
  "/en/settings",
  "/en/settings/security",
  "/en/settings/notifications",
  "/en/settings/data",
];

async function scan(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    // The once-per-session splash fades out on its own; it is not interactive.
    .exclude("[data-testid=splash]")
    .analyze();
  const summary = results.violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.nodes
        .map((n) => `${n.target.join(" ")}${n.any[0]?.message ? ` [${n.any[0].message}]` : ""}`)
        .join(" | ")}`,
  );
  expect.soft(summary, `${label}\n${summary.join("\n")}`).toEqual([]);
}

test("login screen has no WCAG A/AA violations", async ({ page }) => {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto("/en/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await scan(page, `/en/login (${scheme})`);
  }
});

test("main screens have no WCAG A/AA violations", async ({ page }) => {
  test.setTimeout(180_000);
  await setUp(page, "a11y");
  // A few entries so lists, totals and charts render with content.
  for (const [amount, category] of [
    ["4590", "Groceries"],
    ["12000", "Restaurants"],
  ] as const) {
    await openQuickEntry(page);
    await typeAmount(page, amount);
    await chooseCategory(page, category);
    await expect(page.getByText(/^Saved/).first()).toBeVisible();
  }
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const path of SCREENS) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await scan(page, `${path} (${scheme})`);
    }
  }
});
