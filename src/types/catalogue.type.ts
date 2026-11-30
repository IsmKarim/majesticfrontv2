/**
 * Wire types of the NovaHousing public catalogue (`/public/*`).
 *
 * Mirrors what `src/public/public.service.ts` in the backend actually returns —
 * the OpenAPI spec does not describe response bodies yet. Money and areas are
 * numeric *strings* (Postgres Decimal), counts are numbers. Nothing here leaves
 * the adapter: pages only ever see the `Property` shape.
 */

export type CatalogueLanguage = "FR" | "AR" | "EN" | "ES" | "ZH";

export type CatalogueTransactionType = "SALE" | "RENT" | "DAILY_RENT";

export type CatalogueCategory =
    | "APARTMENT"
    | "VILLA"
    | "DUPLEX"
    | "MAISON"
    | "RIAD"
    | "STUDIO"
    | "BUREAU"
    | "LOCAL_COMMERCIAL"
    | "TERRAIN"
    | "FERME";

export type CatalogueAmenity =
    | "BASEMENT"
    | "SECURITY"
    | "BALCONY"
    | "TERRACE"
    | "ELEVATOR"
    | "AIR_CONDITIONING"
    | "POOL"
    | "EQUIPPED_KITCHEN"
    | "EASY_ACCESS"
    | "GARDEN"
    | "OCEAN_VIEW"
    | "HEATING"
    | "CONCIERGE";

export type CatalogueSort = "newest" | "price_asc" | "price_desc";

export interface CatalogueAgency {
    name: string;
    slug: string;
    languages: CatalogueLanguage[];
    defaultLanguage: CatalogueLanguage;
    defaultCurrency: string;
    logoUrl: string | null;
}

/** Signed, sized derivatives — never the stored master. */
export interface CatalogueImage {
    id: string;
    /** 1600 px wide. */
    url: string;
    /** 400×300, cropped to fill. */
    thumbnailUrl: string;
    /** Gallery images only (property detail): 800w, 1600w, 2560w. */
    srcset?: string;
    altText: string | null;
    isCover: boolean;
    width: number | null;
    height: number | null;
    orientation: "LANDSCAPE" | "PORTRAIT" | "SQUARE" | null;
}

/** The public point: the real one moved up to `radiusMeters` away. */
export interface CatalogueLocation {
    latitude: string;
    longitude: string;
    approximate: true;
    radiusMeters: number;
}

export interface CatalogueVideo {
    id: string;
    url: string;
    kind: "FILE" | "EMBED";
    provider: string | null;
    embedUrl: string | null;
    mimeType: string | null;
    order: number;
}

export interface CatalogueListing {
    id: string;
    transactionType: CatalogueTransactionType;
    price: string | null;
    currency: string;
    isPriceOnRequest: boolean;
    deposit: string | null;
    availableFrom: string | null;
    cleaningFee: string | null;
    minNights: number | null;
    maxGuests: number | null;
    checkInTime: string | null;
    checkOutTime: string | null;
    publishedAt: string | null;
}

/** The property fields both reads share. */
export interface CatalogueProperty {
    id: string;
    propertyRef: string;
    slug: string;
    title: string;
    description: string;
    /** The language actually served. */
    language: CatalogueLanguage;
    /** Original first. */
    availableLanguages: CatalogueLanguage[];
    category: CatalogueCategory;
    city: string;
    neighborhood: string | null;
    location: CatalogueLocation | null;
    yearBuilt: number | null;
    propertyCondition: string | null;
    standing: string | null;
    orientation: string | null;
    floorNumber: number | null;
    totalFloors: number | null;
    syndicateFees: string | null;
    totalArea: string | null;
    livingArea: string | null;
    landArea: string | null;
    bedrooms: number | null;
    bathrooms: number | null;
    parkingSpaces: number | null;
    isFurnished: boolean | null;
    amenities: CatalogueAmenity[];
}

/** One row of `GET /public/listings`. */
export interface CatalogueSearchItem extends CatalogueListing {
    property: CatalogueProperty & { coverImage: CatalogueImage | null };
}

/** `GET /public/listings` — the standard page envelope plus the agency block. */
export interface CatalogueSearchResponse {
    agency: CatalogueAgency;
    items: CatalogueSearchItem[];
    page: number;
    limit: number;
    total: number;
    totalPages: number;
}

/** `GET /public/properties/:slug` — flat: the property, with the agency block beside it. */
export interface CataloguePropertyResponse extends CatalogueProperty {
    agency: CatalogueAgency;
    images: CatalogueImage[];
    videos: CatalogueVideo[];
    /** Live listings, most recently published first. Never empty — that is a 404. */
    listings: CatalogueListing[];
}

/** `POST /public/contact`. */
export interface CatalogueContactInput {
    firstName: string;
    lastName?: string;
    phone: string;
    email?: string;
    subject?: string;
    body: string;
    listingId?: string;
}

/** Every error the API returns, framework ones included. */
export interface CatalogueErrorEnvelope {
    statusCode: number;
    code: string;
    message: string;
    details?: Record<string, unknown>;
    timestamp: string;
    path: string;
}
