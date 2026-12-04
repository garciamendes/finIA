import { expect, test, type Page } from "@playwright/test";
import {
  addVirtualAuthenticator,
  signInWithPasskey,
  loginWithEmailCode,
  freshTotp,
  relogin,
  skipPasskeyPrompt,
  uniqueEmail,
} from "./helpers";

async function typeCode(page: Page, code: string) {
  await page.getByLabel(/Code from the authenticator app|Enter a code from the app/).fill(code);
}

test("two-step verification: set up, sign in with the app, recover with a code", async ({ page }) => {
  test.setTimeout(120_000);
  const used = new Set<number>();
  const email = uniqueEmail("mfa");
  await loginWithEmailCode(page, email);
  await skipPasskeyPrompt(page);
  await expect(page.getByRole("heading", { name: /^Hi/ })).toBeVisible();

  // Set up
  await page.goto("/en/settings/security");
  await page.getByRole("button", { name: "Set up" }).click();
  await expect(page.getByRole("img", { name: /QR code/ })).toBeVisible();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await typeCode(page, "000000");
  await expect(page.getByText("Wrong code. Check the app and try again.")).toBeVisible();
  await typeCode(page, await freshTotp(page, secret, used));
  await expect(page.getByText("Two-step verification is on")).toBeVisible();
  await expect(page.getByTestId("recovery-codes").getByRole("listitem")).toHaveCount(10);
  const codes = (await page.getByTestId("recovery-codes").getByRole("listitem").allTextContents()).map((c) => c.trim());
  await page.getByRole("button", { name: "I saved them" }).click();
  await expect(page.getByText("10 recovery codes left.")).toBeVisible();

  // Sign out and back in: the email code alone is not enough.
  await page.goto("/en/settings/security");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/login/);
  await relogin(page, email);
  await expect(page).toHaveURL(/\/en\/login\/verify/);
  await expect(page.getByRole("heading", { name: "Two-step verification" })).toBeVisible();

  // Nothing is reachable before the second step: pages bounce back, APIs refuse.
  await page.goto("/en/transactions");
  await expect(page).toHaveURL(/\/en\/login\/verify/);
  expect((await page.request.get("/api/live")).status()).toBe(401);

  await typeCode(page, await freshTotp(page, secret, used));
  await expect(page.getByRole("heading", { name: /^Hi/ })).toBeVisible();

  // Lost phone: a recovery code gets in and turns two-step verification off.
  await page.goto("/en/settings/security");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/login/);
  await relogin(page, email);
  await expect(page).toHaveURL(/\/en\/login\/verify/);
  await page.getByRole("button", { name: "Lost your phone? Use a recovery code" }).click();
  await page.getByLabel("Recovery code").fill("aaaaa-bbbbb");
  await page.getByRole("button", { name: "Use recovery code" }).click();
  await expect(page.getByText("That recovery code is wrong or was already used.")).toBeVisible();
  await page.getByLabel("Recovery code").fill(codes[3]!.toUpperCase());
  await page.getByRole("button", { name: "Use recovery code" }).click();
  await expect(page).toHaveURL(/\/en\/settings\/security/);
  await expect(page.getByText("Off", { exact: true })).toBeVisible();

  // And the next email login goes straight in.
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/login/);
  await relogin(page, email);
  await skipPasskeyPrompt(page);
  await expect(page.getByRole("heading", { name: /^Hi/ })).toBeVisible();
});

test("two-step verification: new recovery codes and turning it off need a code", async ({ page }) => {
  test.setTimeout(120_000);
  const used = new Set<number>();
  await loginWithEmailCode(page, uniqueEmail("mfa-off"));
  await skipPasskeyPrompt(page);
  await expect(page.getByRole("heading", { name: /^Hi/ })).toBeVisible();
  await page.goto("/en/settings/security");
  await page.getByRole("button", { name: "Set up" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await typeCode(page, await freshTotp(page, secret, used));
  const codes = page.getByTestId("recovery-codes").getByRole("listitem");
  await expect(codes).toHaveCount(10);
  const first = await codes.allTextContents();
  await page.getByRole("button", { name: "I saved them" }).click();

  await page.getByRole("button", { name: "New recovery codes" }).click();
  await typeCode(page, await freshTotp(page, secret, used));
  await expect(codes).toHaveCount(10);
  await expect(codes).not.toHaveText(first);
  await page.getByRole("button", { name: "I saved them" }).click();

  await page.getByRole("button", { name: "Turn off" }).click();
  await typeCode(page, await freshTotp(page, secret, used));
  await expect(page.getByText("Two-step verification is off")).toBeVisible();
  await expect(page.getByText("Off", { exact: true })).toBeVisible();
});

test("Face ID sign-ins skip the app code; email sign-ins still ask for it", async ({ page }) => {
  const { cdp, authenticatorId } = await addVirtualAuthenticator(page);
  const email = uniqueEmail("mfa-passkey");
  await loginWithEmailCode(page, email);
  await page.getByTestId("passkey-enroll").click();
  await expect(page.getByRole("heading", { name: /^Hi/ })).toBeVisible();

  await page.goto("/en/settings/security");
  await page.getByRole("button", { name: "Set up" }).click();
  const secret = (await page.getByTestId("totp-secret").textContent())!.trim();
  await typeCode(page, await freshTotp(page, secret, new Set()));
  await page.getByRole("button", { name: "I saved them" }).click();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/login/);
  await signInWithPasskey(page);
  await expect(page.getByRole("heading", { name: /^Hi/ })).toBeVisible();

  // Without the authenticator, passkey autofill cannot sign in on its own.
  await cdp.send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
  await page.goto("/en/more");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/en\/login/);
  await relogin(page, email);
  await expect(page).toHaveURL(/\/en\/login\/verify/);
});

test("the second step page sends signed-out visitors to login", async ({ page }) => {
  await page.goto("/en/login/verify");
  await expect(page).toHaveURL(/\/en\/login$/);
});
