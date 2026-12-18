import { expect, test, type Page } from "@playwright/test";
import { addVirtualAuthenticator, signIn, uniqueEmail } from "./helpers";

/** Simulates the app having been closed for longer than the timeout: the short-lived unlock is gone. */
async function expireUnlock(page: Page) {
  await page.context().clearCookies({ name: "bm_unlock" });
}

test("app lock: Face ID before the app opens, locked data, the way out", async ({ page }) => {
  test.setTimeout(120_000);
  const { cdp, authenticatorId } = await addVirtualAuthenticator(page);
  await signIn(page, uniqueEmail("lock"));

  // Turn it on.
  await page.goto("/en/settings/security");
  await expect(page.getByText("App lock", { exact: true })).toBeVisible();
  await page.getByLabel("Ask again").selectOption("5");
  await page.getByRole("button", { name: "Turn on app lock" }).click();
  await expect(page.getByText("App lock is on.")).toBeVisible();
  await expect(page.getByText("On for this device")).toBeVisible();
  await expect(page.getByLabel("Ask again")).toHaveValue("5");

  // Reopened later: nothing is shown until the biometric check passes.
  await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: false });
  await expireUnlock(page);
  await page.goto("/en/settings");
  await expect(page).toHaveURL(/\/en\/unlock$/);
  await expect(page.getByRole("heading", { name: "ByeMoney is locked" })).toBeVisible();
  // A failed or cancelled Face ID (NotAllowedError) just leaves the button to try again.
  await page.waitForTimeout(1_000);
  await expect(page.getByRole("button", { name: "Unlock" })).toBeEnabled();

  // Data routes and Server Actions treat a locked session as signed out.
  expect((await page.request.get("/api/live")).status()).toBe(401);

  await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: true });
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page).toHaveURL(/\/en$/);
  expect((await page.request.get("/api/live")).status()).not.toBe(401);

  // The unlock is kept fresh while the app is open.
  const beat = await page.request.post("/api/app-lock/heartbeat");
  expect(await beat.json()).toEqual({ locked: false });

  // Opening it again unlocks right away when Face ID passes on its own (the app opens on home).
  await expireUnlock(page);
  await page.goto("/en/settings/security");
  await expect(page).toHaveURL(/\/en$/);
  await page.goto("/en/settings/security");
  await expect(page.getByText("On for this device")).toBeVisible();

  // Coming back from the background after the timeout locks in place.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.locator("[data-app-lock-cover]")).toBeAttached();
  await page.clock.install();
  await page.clock.fastForward("06:00");
  await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: false });
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByRole("dialog").getByRole("heading", { name: "ByeMoney is locked" })).toBeVisible();
  // Wait for the automatic attempt (failed: no biometric match) to finish.
  await page.waitForTimeout(1_000);
  await expect(page.getByRole("dialog").getByRole("button", { name: "Unlock" })).toBeEnabled();
  await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: true });
  await page.getByRole("dialog").getByRole("button", { name: "Unlock" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("On for this device")).toBeVisible();

  // The way out without Face ID: sign out, which also turns the lock off here.
  await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: false });
  await expireUnlock(page);
  await page.goto("/en");
  await expect(page).toHaveURL(/\/en\/unlock$/);
  await page.getByRole("button", { name: "Sign in another way" }).click();
  await expect(page).toHaveURL(/\/en\/login$/);
  const names = (await page.context().cookies()).map((c) => c.name);
  expect(names).not.toContain("bm_lock");
  expect(names).not.toContain("bm_unlock");
});

test("app lock can be turned off", async ({ page }) => {
  await addVirtualAuthenticator(page);
  await signIn(page, uniqueEmail("lockoff"));
  await page.goto("/en/settings/security");
  await page.getByRole("button", { name: "Turn on app lock" }).click();
  await expect(page.getByText("On for this device")).toBeVisible();
  await page.getByRole("button", { name: "Turn off app lock" }).click();
  await expect(page.getByText("App lock is off for this device.")).toBeVisible();
  await expireUnlock(page);
  await page.goto("/en/settings");
  await expect(page).toHaveURL(/\/en\/settings$/);
});

test("app lock: deleting the lock cookie does not open the session (ADR-065)", async ({ page }) => {
  test.setTimeout(90_000);
  await addVirtualAuthenticator(page);
  await signIn(page, uniqueEmail("lockcookie"));
  await page.goto("/en/settings/security");
  await page.getByRole("button", { name: "Turn on app lock" }).click();
  await expect(page.getByText("App lock is on.")).toBeVisible();

  // An attacker with the browser drops both lock cookies.
  await page.context().clearCookies({ name: "bm_lock" });
  await page.context().clearCookies({ name: "bm_unlock" });
  expect((await page.request.get("/api/live")).status()).toBe(401);
  await page.goto("/en/settings");
  await expect(page).toHaveURL(/\/en\/unlock$/);
});
