import "server-only";

import { ApiError, apiGet, type Paginated } from "./api.client";
import type { PropertyQuery } from "@/features/properties/property.query";
import { isCatalogueEnabled } from "@/config/site";
import {
    PROPERTY_TYPE_TO_CATEGORIES,
    TRANSACTION_TO_API,
    categoryToPropertyType,
    cityName,
    foldCity,
    normalizeTransactionType,
} from "@/config/propertyOptions";
import { type Property, type PropertyImage, mockProperties } from "@/types/property.type";
import type {
    CatalogueAmenity,
    CatalogueImage,
    CatalogueLanguage,
    CatalogueListing,
    CatalogueProperty,
    CataloguePropertyResponse,
    CatalogueSearchResponse,
    CatalogueSort,
    CatalogueTransactionType,
} from "@/types/catalogue.type";

/**
 * The only place that knows where property data comes from.
 *
 * Reads the agency's listings from the NovaHousing public catalogue
 * (`docs/API.md#public-catalogue`) and maps them onto the `Property` shape the
 * pages render. Without `NEXT_PUBLIC_AGENCY_KEY` it falls back to filtering
 * `mockProperties` in memory, so the site still runs with no backend.
 */


// ── Catalogue → Property ─────────────────────────────────────────────────────

/** Money and areas arrive as numeric strings; counts as numbers. */
function toNumber(value: string | null | undefined): number | null {
    if (value == null || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

/** Capitalised like the mocks, so `normalizeTransactionType` yields the URL slugs. */
const TRANSACTION_LABEL: Record<CatalogueTransactionType, string> = {
    SALE: "Sale",
    RENT: "Rent",
    DAILY_RENT: "Shortlet",
};

// The detail page prints these as-is. French, the site's default language.
const CONDITION_LABEL: Record<string, string> = {
    NEUF: "Neuf",
    BON_ETAT: "Bon état",
    A_RENOVER: "À rénover",
    EN_CONSTRUCTION: "En construction",
};

const STANDING_LABEL: Record<string, string> = {
    ECONOMIQUE: "Économique",
    MOYEN_STANDING: "Moyen standing",
    HAUT_STANDING: "Haut standing",
    LUXE: "Luxe",
};

type AmenityFlag =
    | "hasBasement" | "hasSecurity" | "hasBalcony" | "hasTerrace" | "hasElevator"
    | "hasAirConditioning" | "hasPool" | "hasEquippedKitchen" | "hasEasyAccess"
    | "hasGarden" | "hasOceanView" | "hasHeating" | "hasConcierge";

const AMENITY_FLAG: Record<CatalogueAmenity, AmenityFlag> = {
    BASEMENT: "hasBasement",
    SECURITY: "hasSecurity",
    BALCONY: "hasBalcony",
    TERRACE: "hasTerrace",
    ELEVATOR: "hasElevator",
    AIR_CONDITIONING: "hasAirConditioning",
    POOL: "hasPool",
    EQUIPPED_KITCHEN: "hasEquippedKitchen",
    EASY_ACCESS: "hasEasyAccess",
    GARDEN: "hasGarden",
    OCEAN_VIEW: "hasOceanView",
    HEATING: "hasHeating",
    CONCIERGE: "hasConcierge",
};

/** A listing cannot be published without a photo, but a card must never crash on one. */
const PLACEHOLDER_IMAGE: PropertyImage = {
    id: "placeholder",
    url: "/images/properties/hero.png",
    alt: "",
    storageKey: "",
    provider: "local",
    order: 0,
    isCover: true,
    format: "png",
};

function toImage(image: CatalogueImage, order: number, title: string): PropertyImage {
    return {
        id: image.id,
        url: image.url,
        alt: image.altText || title,
        storageKey: "",
        provider: "novahousing",
        order,
        isCover: image.isCover,
        format: "",
        width: image.width,
        height: image.height,
        thumbnailUrl: image.thumbnailUrl,
        srcset: image.srcset ?? null,
    };
}

function amenityFlags(amenities: CatalogueAmenity[]): Record<AmenityFlag, boolean> {
    const present = new Set(amenities);
    const flags = {} as Record<AmenityFlag, boolean>;
    for (const [amenity, key] of Object.entries(AMENITY_FLAG) as [CatalogueAmenity, AmenityFlag][]) {
        flags[key] = present.has(amenity);
    }
    return flags;
}

function toProperty(
    property: CatalogueProperty,
    listing: CatalogueListing,
    images: PropertyImage[],
): Property {
    const coverImage = images.find((img) => img.isCover) ?? images[0] ?? PLACEHOLDER_IMAGE;
    // The catalogue exposes no property timestamps; publication is the closest.
    const published = listing.publishedAt ?? "";

    return {
        id: property.id,
        slug: property.slug,
        title: property.title,
        description: property.description,
        propertyRef: property.propertyRef,
        // Never published by the catalogue — the key already names the agency.
        agencyId: "",
        listingId: listing.id,

        createdAt: published,
        updatedAt: published,
        publishedAt: listing.publishedAt,

        category: property.category,
        transactionType: TRANSACTION_LABEL[listing.transactionType],
        propertyCondition: property.propertyCondition ? CONDITION_LABEL[property.propertyCondition] ?? property.propertyCondition : "",
        // Only ACTIVE listings on ACTIVE properties are ever served.
        propertyStatus: "Active",
        listingStatus: "Available",
        standingLeveling: property.standing ? STANDING_LABEL[property.standing] ?? property.standing : "",
        isFeatured: false,
        isExclusive: false,

        price: toNumber(listing.price) ?? 0,
        currency: listing.currency,
        isPriceOnRequest: listing.isPriceOnRequest,
        deposit: toNumber(listing.deposit),
        commissionRate: null,

        city: property.city,
        neighborhood: property.neighborhood,
        address: null,
        // The public point — already moved up to `radiusMeters` off the building.
        latitude: toNumber(property.location?.latitude),
        longitude: toNumber(property.location?.longitude),
        locationRadiusMeters: property.location?.radiusMeters ?? null,

        totalArea: toNumber(property.totalArea) ?? 0,
        livingArea: toNumber(property.livingArea) ?? 0,
        landArea: toNumber(property.landArea),
        bedrooms: property.bedrooms ?? 0,
        bathrooms: property.bathrooms,
        parkingSpaces: property.parkingSpaces ?? 0,
        floorNumber: property.floorNumber,
        totalFloors: property.totalFloors,
        isFurnished: property.isFurnished ?? false,

        buildingAge: null,
        yearBuilt: property.yearBuilt,
        orientation: property.orientation,
        syndicateFees: toNumber(property.syndicateFees),
        legalStatus: null,
        titleDeedRef: null,
        availableFrom: listing.availableFrom,

        assignedToId: null,

        ...amenityFlags(property.amenities ?? []),

        coverImage,
        images,
        imageUrls: images.map((img) => img.url),
    };
}

// ── Query → catalogue search ─────────────────────────────────────────────────

const CATALOGUE_SORT: Record<PropertyQuery["sort"], CatalogueSort> = {
    newest: "newest",
    "price-asc": "price_asc",
    "price-desc": "price_desc",
};

/**
 * `neighborhood`, `bathrooms` and `equipped` have no catalogue filter. Applying
 * them to one fetched page would break the totals and the paging, so they are
 * not applied at all while the catalogue is the source.
 */
function toCatalogueSearch(query: PropertyQuery, lang: CatalogueLanguage): URLSearchParams {
    const params = new URLSearchParams();
    const { transactionType, propertyType, city, priceMin, priceMax, bedrooms } = query;

    if (transactionType && TRANSACTION_TO_API[transactionType]) params.set("transactionType", TRANSACTION_TO_API[transactionType]);
    // Several categories go comma-separated: a listing matches any of them.
    const categories = propertyType ? PROPERTY_TYPE_TO_CATEGORIES[propertyType] : undefined;
    if (categories?.length) params.set("category", categories.join(","));
    if (city) params.set("city", cityName(city));
    if (priceMin !== undefined) params.set("minPrice", String(priceMin));
    if (priceMax !== undefined) params.set("maxPrice", String(priceMax));
    // 0 is the search bar's "any".
    if (bedrooms) params.set("minBedrooms", String(bedrooms));
    params.set("sort", CATALOGUE_SORT[query.sort]);
    params.set("lang", lang);
    params.set("page", String(query.page));
    params.set("limit", String(query.pageSize));

    return params;
}

/**
 * A catalogue that predates the several-categories filter refuses the list
 * with a 422. Asking again for the main category alone keeps the search
 * working there, as it did before. Safe to delete once every API is updated.
 */
async function getListings(search: URLSearchParams): Promise<CatalogueSearchResponse> {
    try {
        return await apiGet<CatalogueSearchResponse>("public/listings", { search });
    } catch (error) {
        const categories = search.get("category")?.split(",") ?? [];
        if (!(error instanceof ApiError) || error.status !== 422 || categories.length < 2) throw error;

        const single = new URLSearchParams(search);
        single.set("category", categories[0]);
        return apiGet<CatalogueSearchResponse>("public/listings", { search: single });
    }
}

async function searchCatalogue(query: PropertyQuery, lang: CatalogueLanguage): Promise<Paginated<Property>> {
    const res = await getListings(toCatalogueSearch(query, lang));

    return {
        items: res.items.map(({ property, ...listing }) => {
            const cover = property.coverImage ? [toImage(property.coverImage, 0, property.title)] : [];
            return toProperty(property, listing, cover);
        }),
        total: res.total,
        page: res.page,
        pageSize: res.limit,
        totalPages: res.totalPages,
    };
}

/** How far the slug crawl reads: 50 pages of 20 is the first 1,000 live listings. */
const SLUG_CRAWL_MAX_PAGES = 50;

// ── Mock fallback ────────────────────────────────────────────────────────────

function matches(property: Property, query: PropertyQuery): boolean {
    const { transactionType, propertyType, city, neighborhood } = query;
    const { priceMin, priceMax, bedrooms, bathrooms, equipped } = query;

    if (transactionType && normalizeTransactionType(property.transactionType) !== transactionType) return false;
    if (propertyType && categoryToPropertyType(property.category) !== propertyType) return false;
    // The query carries a slug ("plage-des-nations"), the property a name — and
    // the mocks spell "Kenitra" without its accent.
    if (city && foldCity(property.city) !== foldCity(cityName(city))) return false;
    if (neighborhood && property.neighborhood?.toLowerCase() !== neighborhood.toLowerCase()) return false;
    if (priceMin !== undefined && property.price < priceMin) return false;
    if (priceMax !== undefined && property.price > priceMax) return false;
    if (bedrooms !== undefined && bedrooms > 0 && property.bedrooms < bedrooms) return false;
    // A null bathroom count cannot satisfy a "2+ bathrooms" filter.
    if (bathrooms !== undefined && bathrooms > 0 && (property.bathrooms ?? 0) < bathrooms) return false;
    if (equipped === "yes" && !property.hasEquippedKitchen) return false;
    if (equipped === "no" && property.hasEquippedKitchen) return false;

    return true;
}

const COMPARATORS: Record<PropertyQuery["sort"], (a: Property, b: Property) => number> = {
    newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
    "price-asc": (a, b) => a.price - b.price,
    "price-desc": (a, b) => b.price - a.price,
};

function paginate(items: Property[], page: number, pageSize: number): Paginated<Property> {
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    // Clamp rather than return an empty page: ?page=999 should show the last page.
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;

    return {
        items: items.slice(start, start + pageSize),
        total,
        page: safePage,
        pageSize,
        totalPages,
    };
}

// ── Public API ───────────────────────────────────────────────────────────────

export async function fetchProperties(query: PropertyQuery, lang: CatalogueLanguage): Promise<Paginated<Property>> {
    if (isCatalogueEnabled()) return searchCatalogue(query, lang);

    const filtered = mockProperties.filter((p) => matches(p, query)).sort(COMPARATORS[query.sort]);
    return paginate(filtered, query.page, query.pageSize);
}

/**
 * The catalogue has no "featured" flag, so the agency's newest listings stand
 * in for it there.
 */
export async function fetchFeaturedProperties(limit: number, lang: CatalogueLanguage): Promise<Property[]> {
    if (isCatalogueEnabled()) {
        const { items } = await searchCatalogue(
            { sort: "newest", page: 1, pageSize: Math.min(limit, 20) },
            lang,
        );
        return items;
    }

    return mockProperties
        .filter((p) => p.isFeatured)
        .sort(COMPARATORS.newest)
        .slice(0, limit);
}

/**
 * Detail is property-centric — one property can carry a live SALE and a live
 * DAILY_RENT. The page renders one offer: the most recently published.
 */
export async function fetchPropertyBySlug(slug: string, lang: CatalogueLanguage): Promise<Property | null> {
    if (!isCatalogueEnabled()) return mockProperties.find((p) => p.slug === slug) ?? null;

    try {
        const res = await apiGet<CataloguePropertyResponse>(`public/properties/${encodeURIComponent(slug)}`, {
            search: new URLSearchParams({ lang }),
        });
        const listing = res.listings[0];
        if (!listing) return null;

        const images = res.images.map((img, index) => toImage(img, index, res.title));
        return toProperty(res, listing, images);
    } catch (error) {
        // Unknown, archived, or with no live listing left: all a plain 404.
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
    }
}

/**
 * The catalogue has no slug index, so this pages through the listings. Two
 * listings of one property share its slug, hence the Set.
 */
export async function fetchPropertySlugs(): Promise<string[]> {
    if (!isCatalogueEnabled()) return mockProperties.map((p) => p.slug);

    const slugs = new Set<string>();
    for (let page = 1; page <= SLUG_CRAWL_MAX_PAGES; page++) {
        const res = await apiGet<CatalogueSearchResponse>("public/listings", {
            search: new URLSearchParams({ page: String(page), limit: "20" }),
        });
        for (const item of res.items) slugs.add(item.property.slug);
        if (page >= res.totalPages) break;
    }
    return [...slugs];
}
