import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { localizedPath } from "@/components/seo/breadcrumbs";
import { cityName } from "@/config/propertyOptions";
import { locales } from "@/i18n/locales";
import { LANDING_CITIES, landingPath, type LandingIntent } from "./landing.config";

/** The page's `<title>`, description, canonical and language alternates. */
export async function landingMetadata(intent: LandingIntent, city: string, locale: string): Promise<Metadata> {
    if (!LANDING_CITIES.includes(city)) return { robots: { index: false, follow: false } };

    const t = await getTranslations({ locale, namespace: "landing" });
    const values = { intent, city: cityName(city) };
    const path = landingPath(intent, city);

    return {
        title: t("metaTitle", values),
        description: t("metaDescription", values),
        alternates: {
            canonical: localizedPath(locale, path),
            languages: {
                ...Object.fromEntries(locales.map((l) => [l, localizedPath(l, path)])),
                "x-default": path,
            },
        },
        openGraph: { title: t("metaTitle", values), description: t("metaDescription", values), url: localizedPath(locale, path) },
    };
}
