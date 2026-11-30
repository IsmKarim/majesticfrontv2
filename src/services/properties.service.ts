import "server-only";

import { cacheLife, cacheTag } from "next/cache";

import type { Paginated } from "./api.client";
import {
    fetchFeaturedProperties,
    fetchProperties,
    fetchPropertyBySlug,
    fetchPropertySlugs,
} from "./properties.adapter";
import { buildPropertyQuery, type PropertyQuery } from "@/features/properties/property.query";
import { toCatalogueLanguage } from "@/i18n/locales";
import type { Property } from "@/types/property.type";

/**
 * The read API for property data. Every page goes through here.
 *
 * Each function is a `use cache` scope, so its arguments form the cache key —
 * distinct filter combinations get distinct entries with no manual key building.
 * The locale is one of those arguments: the catalogue serves each property's
 * title and description in the requested language, so FR and EN are cached apart.
 * Tags let a future admin mutation call `updateTag("properties")` to flush the
 * whole listing set, or `updateTag("property:<slug>")` for a single listing.
 */

/**
 * For page sections that are nice-to-have (the landing carousels): an API
 * outage hides the section instead of failing the whole page with a 500.
 *
 * Deliberately outside the `use cache` functions — a thrown error is not
 * cached, whereas a fallback returned from inside would be, and would keep
 * the section empty for hours after the API is back.
 */
export async function orEmpty<T>(load: Promise<T[]>, what: string): Promise<T[]> {
    try {
        return await load;
    } catch (error) {
        console.error(`[properties] ${what} unavailable, section hidden:`, error);
        return [];
    }
}

/** Tag names, kept here so revalidation callers don't hand-write strings. */
export const PROPERTY_TAGS = {
    all: "properties",
    featured: "properties:featured",
    bySlug: (slug: string) => `property:${slug}`,
} as const;

export async function getProperties(query: PropertyQuery, locale: string): Promise<Paginated<Property>> {
    "use cache";
    cacheLife("hours");
    cacheTag(PROPERTY_TAGS.all);

    return fetchProperties(query, toCatalogueLanguage(locale));
}

export async function getFeaturedProperties(locale: string, limit = 6): Promise<Property[]> {
    "use cache";
    cacheLife("hours");
    cacheTag(PROPERTY_TAGS.all, PROPERTY_TAGS.featured);

    return fetchFeaturedProperties(limit, toCatalogueLanguage(locale));
}

/** The landing page's second list: most recent listings, newest first. */
export async function getLatestProperties(locale: string, limit = 6): Promise<Property[]> {
    "use cache";
    cacheLife("hours");
    cacheTag(PROPERTY_TAGS.all);

    const { items } = await fetchProperties(
        buildPropertyQuery({ sort: "newest", pageSize: limit }),
        toCatalogueLanguage(locale),
    );
    return items;
}

export async function getPropertyBySlug(slug: string, locale: string): Promise<Property | null> {
    "use cache";
    cacheLife("days");
    cacheTag(PROPERTY_TAGS.all, PROPERTY_TAGS.bySlug(slug));

    return fetchPropertyBySlug(slug, toCatalogueLanguage(locale));
}

/** Backs `generateStaticParams` on the detail route and the sitemap. */
export async function getPropertySlugs(): Promise<string[]> {
    "use cache";
    cacheLife("hours");
    cacheTag(PROPERTY_TAGS.all);

    return fetchPropertySlugs();
}
