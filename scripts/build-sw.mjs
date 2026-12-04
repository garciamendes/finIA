// Builds the service worker into public/serwist/ after `next build`.
//
// The worker used to be served by a Serwist route handler (src/app/serwist/[path]).
// On Vercel that route was prerendered, but whenever the function itself ran it
// crashed at import time: Serwist loads `next/dist/server/config.js`, which is not
// traced into the serverless bundle (ERR_MODULE_NOT_FOUND). Building the files here,
// where the whole `node_modules` is present, and shipping them as static assets
// removes the function entirely. See docs/DECISIONS.md ADR-046.
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

process.env.NODE_ENV ??= "production";

const { createSerwistRoute } = await import("@serwist/turbopack");

const revision = process.env.VERCEL_GIT_COMMIT_SHA ?? randomUUID();
const outDir = path.join(process.cwd(), "public", "serwist");

const route = createSerwistRoute({
  swSrc: "src/app/sw.ts",
  useNativeEsbuild: true,
  // The previous output must not end up in its own precache manifest.
  globIgnores: ["public/serwist/**"],
  additionalPrecacheEntries: [
    { url: "/en/offline", revision },
    { url: "/pt-BR/offline", revision },
  ],
});

await fs.rm(outDir, { recursive: true, force: true });
await fs.mkdir(outDir, { recursive: true });

const files = await route.generateStaticParams();
for (const params of files) {
  const response = await route.GET(new Request("http://localhost/"), { params: Promise.resolve(params) });
  const body = await response.text();
  if (!body) throw new Error(`Service worker build produced an empty ${params.path}`);
  await fs.writeFile(path.join(outDir, params.path), body);
  console.log(`  ✓ public/serwist/${params.path} (${(body.length / 1024).toFixed(1)} KiB)`);
}
