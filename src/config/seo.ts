import { defaultLocale, locales, type Locale } from "@/i18n/locales";

/**
 * Open Graph locale identifiers. These are BCP-47-ish protocol values, not
 * translatable copy, so they stay in code — the actual SEO title, description
 * and keywords live in the message catalogs under the `seo` namespace.
 */
export const ogLocales: Record<Locale, string> = {
  fr: "fr_FR",
  en: "en_US",
  zh: "zh_CN",
};

/** A path in the given locale: unprefixed for the default one ("as-needed"). */
export function localePath(locale: string, path: string): string {
  if (locale === defaultLocale) return path || "/";
  return `/${locale}${path === "/" ? "" : path}`;
}

/**
 * `alternates` for a page that exists in every locale: a self-referencing
 * canonical, one hreflang per locale and `x-default` on the French URL.
 * Without `x-default` (and with any locale missing) search engines are left
 * to pick the "main" version themselves, and can settle on /zh.
 */
export function localeAlternates(locale: string, path: string) {
  return {
    canonical: localePath(locale, path),
    languages: {
      ...Object.fromEntries(locales.map((l) => [l, localePath(l, path)])),
      "x-default": localePath(defaultLocale, path),
    },
  };
}
