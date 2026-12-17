import { createHmac } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, type Browser, type CDPSession, type Locator, type Page } from "@playwright/test";

export function uniqueEmail(prefix = "e2e") {
  return `${prefix}+${Date.now()}${Math.floor(Math.random() * 1000)}@example.com`;
}

function extractCode(text: string): string | null {
  return text.match(/\b(\d{6})\b/)?.[1] ?? null;
}

async function codeFromMailpit(email: string): Promise<string | null> {
  const base = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
  const search = await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}&limit=1`);
  if (!search.ok) return null;
  const { messages } = (await search.json()) as { messages: Array<{ ID: string }> };
  if (!messages?.[0]) return null;
  const message = await fetch(`${base}/api/v1/message/${messages[0].ID}`);
  const body = (await message.json()) as { Text?: string; HTML?: string };
  return extractCode(body.Text ?? "") ?? extractCode((body.HTML ?? "").replace(/<[^>]+>/g, " "));
}

function codeFromDir(email: string): string | null {
  const dir = process.env.E2E_MAIL_DIR;
  if (!dir) return null;
  const file = join(dir, `${email.toLowerCase().replace(/[^a-z0-9@.]/g, "_")}.eml`);
  if (!existsSync(file)) return null;
  // Strip quoted-printable soft breaks and tags before looking for the code.
  const raw = readFileSync(file, "utf8")
    .replace(/=\r?\n/g, "")
    .replace(/<[^>]+>/g, " ");
  return extractCode(
    raw
      .split(/\r?\n\r?\n/)
      .slice(1)
      .join("\n"),
  );
}

/** Polls the mail sink for the latest 6-digit login code sent to `email`. */
export async function waitForLoginCode(email: string, previous?: string): Promise<string> {
  let code: string | null = null;
  await expect
    .poll(
      async () => {
        code = process.env.E2E_MAIL_DIR ? codeFromDir(email) : await codeFromMailpit(email);
        return code && code !== previous ? code : null;
      },
      { timeout: 15_000, message: `login code for ${email}` },
    )
    .not.toBeNull();
  return code!;
}

/** Adds a CDP virtual authenticator that behaves like Face ID / Touch ID. */
export async function addVirtualAuthenticator(page: Page): Promise<{ cdp: CDPSession; authenticatorId: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { cdp, authenticatorId };
}

export async function loginWithEmailCode(page: Page, email: string, locale = "en", previous?: string) {
  await page.goto(`/${locale}/login`);
  await page.getByLabel(/^(Email|E-mail)$/).fill(email);
  const send = page.getByRole("button", { name: /Send code|Enviar código|Use email code|Usar código por e-mail/ });
  await send.click();
  await retryIfEmailThrottled(page, send);
  const code = await waitForLoginCode(email, previous);
  await page.getByLabel(/6-digit code|Código de 6 dígitos/).fill(code);
}

/**
 * Supabase Auth refuses a second sign-in email to the same address within its
 * per-address window (60 s on the local stack). Tests that sign in again wait
 * out that window once instead of failing.
 */
async function retryIfEmailThrottled(page: Page, send: Locator) {
  const alert = page.getByText(/Too many attempts|Muitas tentativas/);
  // Wait for whichever comes first: the code step or the throttle alert.
  await page
    .getByLabel(/6-digit code|Código de 6 dígitos/)
    .or(alert)
    .first()
    .waitFor({ timeout: 10_000 });
  if (!(await alert.isVisible())) return;
  const seconds = Number((await alert.textContent())?.match(/(\d+)/)?.[1] ?? 60);
  await page.waitForTimeout((seconds + 2) * 1_000);
  await send.click();
}

export async function skipPasskeyPrompt(page: Page) {
  const notNow = page.getByRole("button", { name: "Not now" });
  // isVisible() does not wait, so wait for the prompt explicitly.
  const shown = await notNow
    .waitFor({ timeout: 5_000 })
    .then(() => true)
    .catch(() => false);
  if (shown) await notNow.click();
}

export async function signIn(page: Page, email: string) {
  await loginWithEmailCode(page, email);
  await skipPasskeyPrompt(page);
  await expect(page.getByRole("heading", { name: /^Hi/ })).toBeVisible();
}

export async function createHousehold(page: Page, name: string) {
  await page.getByRole("link", { name: "Create household" }).click();
  await expect(page).toHaveURL(/\/households\/new$/);
  await page.waitForLoadState("load");
  await page.getByLabel("Name").fill(name);
  await page.getByRole("button", { name: "Create household" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
}

export async function openQuickEntry(page: Page) {
  await page.getByRole("button", { name: /^Add( transaction)?$/ }).click();
  await expect(page.getByTestId("quick-entry")).toBeVisible();
}

export async function typeAmount(page: Page, digits: string) {
  const sheet = page.getByTestId("quick-entry");
  for (const d of digits) await sheet.getByRole("button", { name: d, exact: true }).click();
}

export async function chooseCategory(page: Page, name: string) {
  await page.getByRole("button", { name: "Choose category" }).click();
  await page.getByRole("button", { name, exact: true }).click();
}

export async function setUp(page: Page, name: string) {
  await signIn(page, uniqueEmail(name));
  await createHousehold(page, `${name} home`);
  await page.goto("/en");
}

export async function joinAsMember(browser: Browser, owner: Page) {
  await owner.goto("/en/household");
  await owner.getByLabel("They join as").selectOption({ label: "Member" });
  await owner.getByRole("button", { name: "Create invite link" }).click();
  const url = await owner.getByTestId("invite-url").inputValue();
  await owner.getByRole("button", { name: "Close" }).click();

  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, locale: "en-US" });
  const page = await context.newPage();
  const email = uniqueEmail("partner");
  await page.goto(new URL(url).pathname.replace(/^\/invite/, "/en/invite"));
  await page.getByLabel("Email").fill(email);
  await page.getByRole("button", { name: /Send code|Use email code/ }).click();
  await page.getByLabel("6-digit code").fill(await waitForLoginCode(email));
  await skipPasskeyPrompt(page);
  await page.getByRole("button", { name: "Accept invite" }).click();
  await expect(page).toHaveURL(/\/en\/household$/);
  return { context, page, email };
}

/** RFC 6238 code (SHA-1, 6 digits, 30 s) for a base32 authenticator secret. */
export function totpCode(secret: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  }
  const bytes = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const hmac = createHmac("sha1", bytes).update(counter).digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  const value = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return value.toString().padStart(6, "0");
}

/** Signing the same user in twice: forget the old code so the helper waits for the new one. */
export async function relogin(page: Page, email: string) {
  const dir = process.env.E2E_MAIL_DIR;
  if (dir) {
    rmSync(join(dir, `${email.toLowerCase().replace(/[^a-z0-9@.]/g, "_")}.eml`), { force: true });
    return loginWithEmailCode(page, email);
  }
  // Mailpit keeps the earlier message: wait for a code different from it.
  const previous = (await codeFromMailpit(email)) ?? undefined;
  await loginWithEmailCode(page, email, "en", previous);
}

/**
 * A TOTP code from a 30 s window not used yet in this test. Supabase Auth may
 * refuse a code from a window that was already used, so tests never reuse one.
 */
export async function freshTotp(page: Page, secret: string, used: Set<number>): Promise<string> {
  for (;;) {
    const window = Math.floor(Date.now() / 30_000);
    // Leave room for the request: skip the last 3 s of a window.
    if (!used.has(window) && Date.now() % 30_000 < 27_000) {
      used.add(window);
      return totpCode(secret);
    }
    await page.waitForTimeout(500);
  }
}

/**
 * Signs in with the virtual authenticator. With a passkey on the device the login
 * page also starts passkey autofill, which can sign in before the button is
 * tapped; either path is fine, so a click on a button that already went away is ignored.
 */
export async function signInWithPasskey(page: Page) {
  const button = page.getByTestId("passkey-login");
  await button.click({ timeout: 5_000 }).catch(async (error: unknown) => {
    if (!/\/login/.test(new URL(page.url()).pathname)) return;
    throw error;
  });
}
