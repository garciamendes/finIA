/**
 * Fails when messages/en.json and messages/pt-BR.json do not have exactly the
 * same keys, or when a value is empty. Run in CI and pre-commit.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compareMessageKeys } from "../src/lib/i18n-keys";

const root = join(import.meta.dirname, "..");
const load = (locale: string) => JSON.parse(readFileSync(join(root, "messages", `${locale}.json`), "utf8"));

const problems = compareMessageKeys({ en: load("en"), "pt-BR": load("pt-BR") });

if (problems.length > 0) {
  console.error("i18n check failed:");
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log("i18n check passed: en and pt-BR have the same keys.");
