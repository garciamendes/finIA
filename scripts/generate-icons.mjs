// Renders PWA icons (PNG) from public/icons/icon.svg using the local Chromium.
// Usage: node scripts/generate-icons.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const root = join(import.meta.dirname, "..");
const svg = readFileSync(join(root, "public/icons/icon.svg"), "utf8");
const BG = "#4F46E5";

// Maskable icons keep the glyph inside the 80% safe zone on a full-bleed background.
const targets = [
  { file: "icon-192.png", size: 192, maskable: false },
  { file: "icon-512.png", size: 512, maskable: false },
  { file: "maskable-192.png", size: 192, maskable: true },
  { file: "maskable-512.png", size: 512, maskable: true },
  { file: "apple-touch-icon.png", size: 180, maskable: true },
];

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage();
for (const { file, size, maskable } of targets) {
  await page.setViewportSize({ width: size, height: size });
  const inner = maskable ? svg.replace('rx="112"', 'rx="0"') : svg;
  const scale = maskable ? 0.8 : 1;
  await page.setContent(
    `<html><body style="margin:0;background:${maskable ? BG : "transparent"};display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px">
      <div style="width:${size * scale}px;height:${size * scale}px">${inner.replace("<svg ", '<svg width="100%" height="100%" ')}</div>
    </body></html>`,
  );
  await page.screenshot({ path: join(root, "public/icons", file), omitBackground: !maskable });
  console.log("wrote", file);
}
await browser.close();
