import type { CatalogueLanguage } from '@/types/catalogue.type';

export const locales = ['fr', 'en', 'zh'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'fr';

/** The catalogue's `?lang=` for each site locale. */
export const CATALOGUE_LANGUAGE: Record<Locale, CatalogueLanguage> = { fr: 'FR', en: 'EN', zh: 'ZH' };

/**
 * The `<html lang>` value. `zh-Hans` rather than `zh` so browsers pick
 * Simplified glyph forms and a Simplified Chinese fallback font.
 */
export const HTML_LANG: Record<Locale, string> = { fr: 'fr', en: 'en', zh: 'zh-Hans' };

/** Number and currency formatting: the locale's conventions, in Morocco. */
export function intlLocale(locale: string): string {
  return `${locale}-MA`;
}

/** Unknown locales read in the default one rather than failing. */
export function toCatalogueLanguage(locale: string): CatalogueLanguage {
  return CATALOGUE_LANGUAGE[locale as Locale] ?? CATALOGUE_LANGUAGE[defaultLocale];
}
