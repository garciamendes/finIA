import { defineConfig, devices } from "@playwright/test";

/**
 * E2E tests need the app plus Supabase Auth running:
 *   pnpm db:start            # local Supabase (Auth + Postgres + Mailpit)
 *   pnpm build && pnpm start # or let `webServer` below start it
 *   pnpm test:e2e
 * Login codes are read from Mailpit (MAILPIT_URL, default http://127.0.0.1:54324)
 * or from a directory of .eml files (E2E_MAIL_DIR).
 * Set RATE_LIMIT_DISABLED=true for the app under test: all logins share one IP.
 */
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const executablePath = process.env.CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "off",
    locale: "en-US",
    launchOptions: executablePath ? { executablePath } : {},
  },
  projects: [
    { name: "mobile-chromium", use: { ...devices["Pixel 7"], viewport: { width: 360, height: 780 } } },
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] }, testMatch: /.*\.desktop\.spec\.ts/ },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: "pnpm start", url: baseURL, reuseExistingServer: true, timeout: 120_000 },
});
