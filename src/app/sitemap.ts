import type { MetadataRoute } from "next";
import { siteConfig } from "@/config/site";
import { locales, defaultLocale } from "@/i18n/locales";
import { localeAlternates, localePath } from "@/config/seo";
import { LANDING_PAGES } from "@/features/landing/landing.config";
import { getPropertySlugs } from "@/services/properties.service";

// Routes that actually exist and render real content — keep in sync with src/app/[locale]
const ROUTES: { path: string; priority: number; changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"] }[] = [
  { path: "", priority: 1, changeFrequency: "weekly" },
  { path: "/about", priority: 0.7, changeFrequency: "monthly" },
  { path: "/team", priority: 0.6, changeFrequency: "monthly" },
  { path: "/services", priority: 0.7, changeFrequency: "monthly" },
  { path: "/properties", priority: 0.9, changeFrequency: "daily" },
  { path: "/contact", priority: 0.6, changeFrequency: "monthly" },
  { path: "/rdv", priority: 0.5, changeFrequency: "monthly" },
];

/**
 * One `<url>` per locale, each carrying the full hreflang set plus
 * `x-default` (the French URL). Listing only the French URLs leaves /en and /zh
 * discoverable solely as alternates, and without `x-default` search engines
 * pick the "main" version on their own.
 */
function entries(
  path: string,
  priority: number,
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"],
  lastModified: Date,
): MetadataRoute.Sitemap {
  const { languages } = localeAlternates(defaultLocale, path);
  const absolute = Object.fromEntries(
    Object.entries(languages).map(([lang, href]) => [lang, `${siteConfig.url}${href}`])
  );
  return locales.map((locale) => ({
    url: `${siteConfig.url}${localePath(locale, path)}`,
    lastModified,
    changeFrequency,
    // The French page stays the strongest hint for the bare domain.
    priority: locale === defaultLocale ? priority : Math.round(priority * 0.8 * 10) / 10,
    alternates: { languages: absolute },
  }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Cached alongside the listing data, so the timestamp is stable across the
  // sitemap's own cache lifetime rather than moving on every request.
  "use cache";

  const lastModified = new Date();
  const slugs = await getPropertySlugs();

  return [
    ...ROUTES.flatMap(({ path, priority, changeFrequency }) =>
      entries(path, priority, changeFrequency, lastModified)
    ),
    ...LANDING_PAGES.flatMap(({ path }) => entries(path, 0.8, "daily", lastModified)),
    ...slugs.flatMap((slug) => entries(`/properties/${slug}`, 0.8, "daily", lastModified)),
  ];
}
