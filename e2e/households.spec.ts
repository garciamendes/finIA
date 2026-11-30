import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginWithEmailCode, uniqueEmail, waitForLoginCode } from "./helpers";

async function skipPasskeyPrompt(page: Page) {
  const notNow = page.getByRole("button", { name: "Not now" });
  if (await notNow.isVisible({ timeout: 5_000 }).catch(() => false)) await notNow.click();
}

async function signIn(page: Page, email: string) {
  await loginWithEmailCode(page, email);
  await skipPasskeyPrompt(page);
  await expect(page.getByRole("heading", { name: /^Hi/ })).toBeVisible();
}

async function createHousehold(page: Page, name: string) {
  await page.getByRole("link", { name: "Create household" }).click();
  await expect(page).toHaveURL(/\/households\/new$/);
  await page.waitForLoadState("load");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create household" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
}

async function createInviteLink(page: Page, role: "Member" | "Viewer", label: string): Promise<string> {
  await page.getByLabel("They join as").selectOption({ label: role });
  await page.getByLabel("Label (optional)").fill(label);
  await page.getByRole("button", { name: "Create invite link" }).click();
  const url = await page.getByTestId("invite-url").inputValue();
  expect(url).toMatch(/\/invite\/[A-Za-z0-9_-]{43}$/);
  await page.getByRole("button", { name: "Close" }).click();
  return url;
}

/** Opens the invite signed out, signs in from the login page and accepts. */
async function acceptAsNewUser(browser: Browser, url: string, email: string) {
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: "en-US" });
  const page = await context.newPage();
  await page.goto(new URL(url).pathname.replace(/^\/invite/, "/en/invite"));
  await expect(page.getByText("Sign in to accept your household invite.")).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: /Send code|Use email code/ }).click();
  await page.getByLabel("6-digit code").fill(await waitForLoginCode(email));
  await skipPasskeyPrompt(page);
  await expect(page.getByRole("heading", { name: /^Join / })).toBeVisible();
  await page.getByRole("button", { name: "Accept invite" }).click();
  await expect(page).toHaveURL(/\/en\/household$/);
  return { context, page };
}

test("owner invites a member, changes roles and sees the audit log", async ({ page, browser }) => {
  await signIn(page, uniqueEmail("owner"));
  await createHousehold(page, "Casa E2E");

  const url = await createInviteLink(page, "Member", "For Ana");
  await expect(page.getByTestId("invite-row").first()).toContainText("Active");

  const ana = await acceptAsNewUser(browser, url, uniqueEmail("ana"));
  await expect(ana.page.getByRole("heading", { name: "Casa E2E", level: 1 })).toBeVisible();
  // Members cannot manage invites.
  await expect(ana.page.getByRole("heading", { name: "Invite links" })).toHaveCount(0);

  // The link is single use.
  const late = await ana.context.browser()!.newContext({ locale: "en-US" });
  const latePage = await late.newPage();
  await signIn(latePage, uniqueEmail("late"));
  await latePage.goto(new URL(url).pathname.replace(/^\/invite/, "/en/invite"));
  await expect(latePage.getByTestId("invite-status")).toHaveAttribute("data-status", "used");
  await late.close();

  // Owner sees who accepted, then demotes Ana to viewer.
  await page.reload();
  await expect(page.getByTestId("invite-row").first()).toContainText("Accepted");
  const anaRow = page.getByTestId("member-row").filter({ hasText: "ana+" });
  await anaRow.getByRole("combobox").selectOption("viewer");
  await expect(page.getByText("Role updated")).toBeVisible();

  // Ana now has read-only access to household settings.
  await ana.page.reload();
  await expect(ana.page.getByText("Only owners can change these settings.")).toBeVisible();
  await expect(ana.page.getByLabel("Name")).toBeDisabled();

  await page.goto("/en/household/activity");
  const rows = page.getByTestId("audit-row");
  await expect(rows.first()).toContainText("role from Member to Viewer");
  await expect(page.getByText(/joined as Member/)).toBeVisible();
  await expect(page.getByText(/created the household/)).toBeVisible();

  await ana.context.close();
});

test("revoked invite links stop working", async ({ page, browser }) => {
  await signIn(page, uniqueEmail("owner2"));
  await createHousehold(page, "Revoke Test");
  const url = await createInviteLink(page, "Viewer", "Temp");

  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Revoke Temp" }).click();
  await expect(page.getByTestId("invite-row").first()).toContainText("Revoked");

  const other = await browser.newContext({ locale: "en-US" });
  const otherPage = await other.newPage();
  await signIn(otherPage, uniqueEmail("guest"));
  await otherPage.goto(new URL(url).pathname.replace(/^\/invite/, "/en/invite"));
  await expect(otherPage.getByTestId("invite-status")).toHaveAttribute("data-status", "revoked");
  await other.close();
});

test("owner deletes the household after typing its name", async ({ page }) => {
  await signIn(page, uniqueEmail("owner3"));
  await createHousehold(page, "Delete Me");
  const button = page.getByRole("button", { name: "Delete permanently" });
  await expect(button).toBeDisabled();
  await page.getByLabel("Type Delete Me to confirm").fill("Delete Me");
  await button.click();
  await expect(page.getByRole("heading", { name: "Create your household" })).toBeVisible();
});
