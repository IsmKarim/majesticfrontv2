import type { CatalogueLanguage } from '@/types/catalogue.type';

export const locales = ['fr', 'en'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'fr';

/** The catalogue's `?lang=` for each site locale. */
export const CATALOGUE_LANGUAGE: Record<Locale, CatalogueLanguage> = { fr: 'FR', en: 'EN' };

/** Unknown locales read in the default one rather than failing. */
export function toCatalogueLanguage(locale: string): CatalogueLanguage {
  return CATALOGUE_LANGUAGE[locale as Locale] ?? CATALOGUE_LANGUAGE[defaultLocale];
}
