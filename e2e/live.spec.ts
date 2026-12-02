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

  await page.goto("/en/transactions");
  const scheduled = page.getByRole("region", { name: "Scheduled" });
  await expect(scheduled.getByTestId("transaction-row").filter({ hasText: "Condo fee" })).toHaveCount(1);
  await page.goto("/en");
  await expect(
    page.getByRole("region", { name: "Coming up in the next 30 days" }).getByText("Condo fee"),
  ).toBeVisible();

  await page.goto("/en/recurring/new");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Amount").fill("1500");
  await page.getByLabel("Description").fill("House rent");
  await page.getByLabel("Repeats", { exact: true }).selectOption("monthEnd");
  await page.getByLabel("First date").fill("2027-02-10");
  await expect(page.getByLabel("First date")).toHaveValue("2027-02-28");
  await expect(page.getByText("Always posts on the month's last day")).toBeVisible();
  // Start this month so the first rent shows on the home page.
  await page.getByLabel("First date").fill(daysFromNow(0));
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/en\/recurring$/);
  await expect(page.getByRole("link", { name: /House rent/ }).last()).toContainText("Last day of every month");
  await page.goto("/en");
  const comingUp = page.getByRole("region", { name: "Coming up in the next 30 days" });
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
