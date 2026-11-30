"use client";

import { useEffect } from "react";
import { useLocale } from "next-intl";
import { toCatalogueLanguage } from "@/i18n/locales";
import { recordPageView } from "@/services/catalogue.browser";

/**
 * Reports one visit to this property page to the agency's listing statistics.
 * Rendered by the (cached) server page; the request itself only ever leaves
 * from the visitor's browser, after load. Renders nothing.
 */
export default function PropertyViewBeacon({ slug, listingId }: { slug: string; listingId?: string | null }) {
    const locale = useLocale();

    useEffect(() => {
        recordPageView(slug, { listingId: listingId ?? undefined, lang: toCatalogueLanguage(locale) });
    }, [slug, listingId, locale]);

    return null;
}
