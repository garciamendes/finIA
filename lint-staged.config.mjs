const config = {
  "*.{ts,tsx,mjs,mts}": ["eslint --max-warnings=0 --fix", "prettier --write"],
  "*.{json,md,css,yml,yaml}": ["prettier --write"],
  // Any message catalog change re-checks key parity (ignores file args).
  "messages/*.json": () => "tsx scripts/check-i18n.ts",
};

export default config;
