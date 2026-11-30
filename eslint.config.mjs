import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const SERVER_ONLY_MODULES = [
  "@/lib/supabase/admin",
  "@/lib/supabase/server",
  "@/lib/env.server",
  "@/db/client",
  "@/lib/rate-limit",
  "@/lib/auth/session",
  "@/i18n/server",
  "@/features/*/queries",
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "no-console": ["warn", { allow: ["warn", "error", "info"] }],
    },
  },
  {
    // Client code must never import server-only modules (secrets, DB, service role).
    // `server-only` also fails the build, this catches it earlier in the editor.
    files: ["src/**/components/**/*.{ts,tsx}", "src/components/**/*.{ts,tsx}", "src/**/*-client.ts", "src/**/use-*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: SERVER_ONLY_MODULES,
              message: "Server-only module: call it from a Server Component or Server Action instead.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["scripts/**", "e2e/**", "*.config.*"],
    rules: { "no-console": "off" },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "public/**",
    "coverage/**",
    "playwright-report/**",
  ]),
]);

export default eslintConfig;
