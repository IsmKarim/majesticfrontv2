import { CITIES, foldCity } from "@/config/propertyOptions";

/**
 * The area landing pages: one per intent and place, at a URL that reads like
 * the search it answers — `/vente/kenitra`, `/location/mehdia`.
 */

export type LandingIntent = "sale" | "rent";

/** URL segment -> the search's transaction type. */
export const LANDING_SEGMENTS = { vente: "sale", location: "rent" } as const satisfies Record<string, LandingIntent>;
export type LandingSegment = keyof typeof LANDING_SEGMENTS;

const SEGMENT_OF: Record<LandingIntent, LandingSegment> = { sale: "vente", rent: "location" };

export const LANDING_CITIES = CITIES.map((c) => c.value);

export function landingPath(intent: LandingIntent, citySlug: string): string {
    return `/${SEGMENT_OF[intent]}/${citySlug}`;
}

/** Every landing page, for the sitemap and the cross links. */
export const LANDING_PAGES = (Object.keys(SEGMENT_OF) as LandingIntent[]).flatMap((intent) =>
    LANDING_CITIES.map((city) => ({ intent, city, path: landingPath(intent, city) })),
);

/**
 * The landing page a listing belongs under, from its stored values ("Rent",
 * "Kénitra") — or null when it is a holiday let or in a place without a page.
 */
export function landingPathFor(transactionType: string, cityName: string): string | null {
    const intent = transactionType.toLowerCase();
    if (intent !== "sale" && intent !== "rent") return null;
    const city = CITIES.find((c) => foldCity(c.label) === foldCity(cityName));
    return city ? landingPath(intent, city.value) : null;
}
