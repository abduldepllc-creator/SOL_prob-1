/**
 * Locale configuration. Phase 1 ships English only; Urdu (RTL) is declared so
 * the root layout already derives `lang` and `dir` from configuration rather
 * than hardcoding them. Translations are intentionally not built yet.
 */
export const locales = {
  en: { label: "English", dir: "ltr" },
  ur: { label: "اردو", dir: "rtl" },
} as const;

export type AppLocale = keyof typeof locales;

export const defaultLocale: AppLocale = "en";
/** Locales users can actually select today. */
export const enabledLocales: readonly AppLocale[] = ["en"];
