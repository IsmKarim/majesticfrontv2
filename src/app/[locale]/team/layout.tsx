import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { defaultLocale, locales, type Locale } from "@/i18n/locales";
import { localeAlternates } from "@/config/seo";

// Metadata lives in this sibling layout, matching about/services, rather than
// being co-located with the page component.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: raw } = await params;
  const locale = (locales.includes(raw as Locale) ? raw : defaultLocale) as Locale;
  const t = await getTranslations({ locale, namespace: "team" });

  return {
    title: t("metaTitle"),
    description: t("metaDescription"),
    alternates: localeAlternates(locale, "/team"),
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
