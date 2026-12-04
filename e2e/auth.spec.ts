import { expect, test } from "@playwright/test";
import { addVirtualAuthenticator, loginWithEmailCode, uniqueEmail } from "./helpers";

test.describe("passwordless login", () => {
  test("email code -> Face ID prompt -> passkey sign-in -> manage passkeys", async ({ page }) => {
    const { cdp, authenticatorId } = await addVirtualAuthenticator(page);
    const email = uniqueEmail("ana");

    // 1. Sign in with an email code; first login offers Face ID.
    await loginWithEmailCode(page, email);
    await expect(page.getByRole("heading", { name: "Use Face ID next time?" })).toBeVisible();

    // 2. Register a passkey (virtual authenticator answers like Face ID).
    await page.getByTestId("passkey-enroll").click();
    await expect(page.getByRole("heading", { name: /^Hi/ })).toBeVisible();
    const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
    expect(credentials).toHaveLength(1);
    expect(credentials[0]?.rpId).toBe("localhost");

    // 3. Sign out, then sign back in with the passkey (primary button now).
    await page.goto("/en/more");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/en\/login/);
    const passkeyButton = page.getByTestId("passkey-login");
    await expect(passkeyButton).toBeVisible();
    await passkeyButton.click();
    await expect(page.getByRole("heading", { name: /^Hi/ })).toBeVisible();

    // 4. Security settings list the passkey; rename it.
    await page.goto("/en/settings/security");
    await expect(page.getByText("Email code", { exact: true })).toBeVisible();
    await page
      .getByRole("button", { name: /^Rename:/ })
      .first()
      .click();
    await page.getByLabel("Passkey name").fill("My phone");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("My phone")).toBeVisible();
  });

  test("wrong code shows an error and keeps the user on the code step", async ({ page }) => {
    const email = uniqueEmail("wrong");
    await page.goto("/en/login");
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: /Send code|Use email code/ }).click();
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
    await page.getByLabel("6-digit code").fill("000000");
    await expect(page.getByText("That code is not valid")).toBeVisible();
  });

  test("protected pages redirect to login and keep the destination", async ({ page }) => {
    await page.goto("/en/settings");
    await expect(page).toHaveURL(/\/en\/login\?next=%2Fsettings/);
  });
});
