// Renders iOS launch images (apple-touch-startup-image) into public/splash/,
// light and dark, for each iPhone screen size in src/lib/pwa/startup-images.ts.
// They match the first frame of the in-app splash, so the hand-off is seamless.
// Usage: node scripts/generate-splash.mjs  (CHROMIUM_PATH overrides the browser)
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const root = join(import.meta.dirname, "..");
const out = join(root, "public/splash");
mkdirSync(out, { recursive: true });

// Same screen list as the <link> tags (src/lib/pwa/startup-images.ts).
const screens = JSON.parse(readFileSync(join(root, "src/lib/pwa/startup-screens.json"), "utf8"));
const font = readFileSync(join(root, "node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2")).toString(
  "base64",
);
const themes = {
  light: { bg: "#f7f8fa", text: "#0f172a", tile: "#4f46e5", glyph: "#ffffff" },
  dark: { bg: "#0e1116", text: "#e6e9ef", tile: "#818cf8", glyph: "#0e1116" },
};

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
for (const { width, height, ratio } of screens) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: ratio });
  for (const [name, c] of Object.entries(themes)) {
    await page.setContent(`<!doctype html><html><head><style>
      @font-face { font-family: Geist; src: url(data:font/woff2;base64,${font}) format("woff2"); font-weight: 100 900; }
      html, body { margin: 0; height: 100%; background: ${c.bg}; }
      body { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
             font-family: Geist, sans-serif; color: ${c.text}; }
      /* Flat colors only: gradients and shadows make each PNG ~50x bigger. */
      svg { width: 104px; height: 104px; margin-bottom: 14px; }
      p { margin: 0; font-size: 30px; font-weight: 800; letter-spacing: -0.02em; }
    </style></head><body>
      <svg viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="${c.tile}"/>
        <g fill="none" stroke="${c.glyph}" stroke-width="28" stroke-linecap="round" stroke-linejoin="round">
          <path d="M136 184h220a40 40 0 0 1 40 40v128a40 40 0 0 1-40 40H156a40 40 0 0 1-40-40V164a40 40 0 0 1 40-40h176"/>
          <circle cx="336" cy="288" r="10" fill="${c.glyph}"/></g></svg>
      <p>ByeMoney</p>
    </body></html>`);
    await page.evaluate(() => document.fonts.ready);
    const file = `${name}-${width * ratio}x${height * ratio}.png`;
    await page.screenshot({ path: join(out, file) });
    console.log("wrote", file);
  }
  await page.close();
}
await browser.close();
