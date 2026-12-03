import { expect, test } from "@playwright/test";
import { loginWithEmailCode, uniqueEmail } from "./helpers";

test("profile, language and theme are saved to the profile", async ({ page }) => {
  const email = uniqueEmail("bruno");
  await loginWithEmailCode(page, email);
  // Skip the Face ID prompt if shown (no authenticator in this test).
  const notNow = page.getByRole("button", { name: "Not now" });
  if (await notNow.isVisible({ timeout: 5_000 }).catch(() => false)) await notNow.click();
  await expect(page.getByRole("heading", { name: /^Hi/ })).toBeVisible();

  await page.goto("/en/settings");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Name").fill("Bruno");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();

  // Theme
  await page.getByText("Dark", { exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);

  // Language switch persists and moves to /pt-BR
  await page.getByText("Português", { exact: true }).click();
  await expect(page).toHaveURL(/\/pt-BR\/settings/);
  await expect(page.getByRole("heading", { name: "Configurações" })).toBeVisible();

  await page.goto("/pt-BR");
  // The greeting follows the time of day ("Bom dia", "Boa tarde", "Boa noite").
  await expect(page.getByRole("heading", { name: /^(Bom dia|Boa tarde|Boa noite), Bruno/ })).toBeVisible();
});
