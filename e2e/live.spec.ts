import { expect, test } from "@playwright/test";
import { chooseCategory, joinAsMember, openQuickEntry, setUp, typeAmount } from "./helpers";

function daysFromNow(days: number) {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

test("future entries show as scheduled and month-end rules stay on the last day", async ({ page }) => {
  await setUp(page, "scheduled");
  await openQuickEntry(page);
  await typeAmount(page, "69000");
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByLabel("Description").fill("Condo fee");
  await page.getByTestId("quick-entry").getByLabel("Date").fill(daysFromNow(10));
  await chooseCategory(page, "Housing");
  await expect(page.getByText(/Saved/).first()).toBeVisible();

  const scheduled = page.getByRole("region", { name: "Scheduled" });
  // The save can still be in flight when the toast shows; reload until it lands.
  await expect(async () => {
    await page.goto("/en/transactions");
    await expect(scheduled.getByTestId("transaction-row").filter({ hasText: "Condo fee" })).toHaveCount(1, {
      timeout: 2_000,
    });
  }).toPass({ timeout: 15_000 });
  await page.goto("/en");
  await expect(page.getByRole("region", { name: "To pay this month" }).getByText("Condo fee")).toBeVisible();

  await page.goto("/en/recurring/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Amount").fill("1500");
  await page.getByLabel("Description").fill("House rent");
  await page.getByLabel("Due day").selectOption("end");
  await expect(page.getByText("Due on the last day of each month")).toBeVisible();
  // The due day follows the first due date; "end of month" uses that month's length.
  await page.getByLabel("First due date").fill("2027-02-10");
  await expect(page.getByLabel("Due day")).toHaveValue("10");
  await page.getByLabel("Due day").selectOption("end");
  await expect(page.getByLabel("First due date")).toHaveValue("2027-02-28");
  await page.getByLabel("First due date").fill("2027-01-30");
  await expect(page.getByLabel("Due day")).toHaveValue("end");
  await expect(page.getByLabel("First due date")).toHaveValue("2027-01-31");
  // Start this month so the first rent shows on the home page.
  await page.getByLabel("First due date").fill(daysFromNow(0));
  await page.getByLabel("Due day").selectOption("end");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/recurring$/);
  await expect(page.getByRole("link", { name: /House rent/ }).last()).toContainText("Every month on the last day");
  await page.goto("/en");
  const comingUp = page.getByRole("region", { name: "To pay this month" });
  await expect(comingUp.getByText("House rent")).toBeVisible();
  await expect(comingUp.getByText("Condo fee")).toBeVisible();
});

test("entries another member adds show up live", async ({ page, browser }) => {
  await setUp(page, "live");
  const partner = await joinAsMember(browser, page);
  await page.goto("/en/transactions");
  await page.waitForLoadState("networkidle");

  await partner.page.goto("/en");
  await openQuickEntry(partner.page);
  await typeAmount(partner.page, "2350");
  await partner.page.getByRole("button", { name: "More details" }).click();
  await partner.page.getByLabel("Description").fill("Market run");
  await chooseCategory(partner.page, "Groceries");
  await expect(partner.page.getByText(/Saved/).first()).toBeVisible();

  await expect(page.getByText(/added an expense/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("transaction-row").filter({ hasText: "Market run" })).toHaveCount(1);
  await partner.context.close();
});

test("pulling down in the installed app refreshes the page", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await context.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query: string) =>
      query.includes("display-mode: standalone")
        ? ({ ...original(query), matches: true } as MediaQueryList)
        : original(query);
  });
  const page = await context.newPage();
  await setUp(page, "pull");
  await page.waitForLoadState("networkidle");

  const cdp = await context.newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x: 200, y }] });
  const refresh = page.waitForRequest((r) => r.headers()["rsc"] === "1" && r.method() === "GET");
  await touch("touchStart", 150);
  for (let y = 170; y <= 450; y += 20) await touch("touchMove", y);
  await expect(page.getByText("Release to refresh")).toBeAttached();
  await touch("touchEnd");
  await refresh;
  await context.close();
});

test("quick entry can repeat on the last day of every month", async ({ page }) => {
  await setUp(page, "monthend");
  await openQuickEntry(page);
  await typeAmount(page, "69000");
  await page.getByRole("button", { name: "More details" }).click();
  await page.getByLabel("Description").fill("Rent");
  await page.getByTestId("quick-entry-kind").getByText("Recurring", { exact: true }).click();
  await page.getByLabel("Repeat").selectOption("monthEnd");
  await expect(page.getByText("Due on the last day of each month")).toBeVisible();
  await page.getByLabel("First due date").fill("2027-02-10");
  await expect(page.getByLabel("First due date")).toHaveValue("2027-02-28");
  await chooseCategory(page, "Housing");
  await expect(page.getByText(/set it to repeat/)).toBeVisible();

  await expect(async () => {
    await page.goto("/en/recurring");
    await expect(page.getByRole("link", { name: /Rent/ }).last()).toContainText("Every month on the last day", {
      timeout: 2_000,
    });
  }).toPass({ timeout: 15_000 });
  await page.getByRole("link", { name: /Rent/ }).last().click();
  await expect(page.getByTestId("rule-repeat-summary")).toHaveText("Every month on the last day");
});

test("home warns before cash runs out and pays a bill in one tap", async ({ page }) => {
  await setUp(page, "runway");
  const entry = async (kind: "Income" | null, cents: string, description: string, days: number, category: string) => {
    await openQuickEntry(page);
    if (kind) await page.getByTestId("quick-entry").getByText(kind, { exact: true }).click();
    await typeAmount(page, cents);
    await page.getByRole("button", { name: "More details" }).click();
    await page.getByLabel("Description").fill(description);
    if (days) await page.getByTestId("quick-entry").getByLabel("Date").fill(daysFromNow(days));
    await chooseCategory(page, category);
    await expect(page.getByText(/Saved/).first()).toBeVisible();
  };
  await entry("Income", "100000", "Paycheck", 0, "Salary");
  await entry(null, "69000", "Condo fee", 2, "Housing");
  await entry(null, "50000", "Internet", 4, "Housing");
  await entry("Income", "200000", "Freelance", 6, "Salary");

  // $1,000 now, $1,190 due before the next income: $190 short on the Internet's due day.
  const runway = page.getByTestId("cash-runway");
  await expect(async () => {
    await page.goto("/en");
    await expect(runway).toHaveAttribute("data-state", "short", { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(runway).toContainText("$190.00 short");
  await expect(runway).toContainText("before the income on");

  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Mark Condo fee as paid" }).click();
  await expect(page.getByText("Take $690.00 out of the wallet?")).toBeVisible();
  await page.getByRole("button", { name: "Confirm payment" }).click();
  await expect(page.getByText("Marked as paid")).toBeVisible();
  await expect(page.getByTestId("total-balance")).toHaveText("$310.00");
  await expect(page.getByTestId("posted-bill").filter({ hasText: "Condo fee" })).toHaveAttribute("data-paid", "true");
  await expect(page.getByRole("button", { name: "Mark Condo fee as paid" })).toHaveCount(0);
});
