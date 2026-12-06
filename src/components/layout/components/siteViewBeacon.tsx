"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useLocale } from "next-intl";

import { locales, toCatalogueLanguage } from "@/i18n/locales";
import { noteSitePage, recordSiteView, type SitePage } from "@/services/catalogue.browser";

const PAGES: Record<string, SitePage> = {
    "/": "HOME",
    "/properties": "SEARCH",
    "/team": "TEAM",
    "/contact": "CONTACT",
    "/about": "ABOUT",
};

/** `/en/team` -> `/team`; the default locale carries no prefix. */
function withoutLocale(pathname: string): string {
    const [, first, ...rest] = pathname.split("/");
    if ((locales as readonly string[]).includes(first)) return `/${rest.join("/")}`.replace(/\/$/, "") || "/";
    return pathname.replace(/\/$/, "") || "/";
}

/**
 * Tells the agency's website analytics which page was shown (docs/API.md,
 * "Site-view beacon"): once per page, client-side navigations included.
 * Renders nothing.
 */
export default function SiteViewBeacon() {
    const pathname = usePathname();
    const locale = useLocale();
    const sent = useRef<string | null>(null);

    useEffect(() => {
        // The effect runs twice in development; one beacon per page all the same.
        if (sent.current === pathname) return;
        sent.current = pathname;

        const path = withoutLocale(pathname);
        // A property's page sends its own beacon; it only becomes the referrer.
        if (path.startsWith("/properties/")) return noteSitePage();
        // Pages opened by a private token send nothing at all.
        if (path.startsWith("/fiche/") || path.startsWith("/rdv/")) return;

        recordSiteView(PAGES[path] ?? "OTHER", toCatalogueLanguage(locale));
    }, [pathname, locale]);

    return null;
}
