import { defineRouting } from "next-intl/routing";

export const locales = ["en", "pt-BR"] as const;
export type Locale = (typeof locales)[number];

export const routing = defineRouting({
  locales,
  defaultLocale: "en",
  // Every URL carries its locale (/en/..., /pt-BR/...). The first visit is
  // detected from Accept-Language; afterwards the NEXT_LOCALE cookie (set when
  // the user picks a language in Settings) wins.
  localePrefix: "always",
  localeCookie: { name: "NEXT_LOCALE", maxAge: 60 * 60 * 24 * 365 },
});

/** Household currency default per locale (editable per household in Phase 2). */
export const DEFAULT_CURRENCY: Record<Locale, string> = {
  en: "USD",
  "pt-BR": "BRL",
};
