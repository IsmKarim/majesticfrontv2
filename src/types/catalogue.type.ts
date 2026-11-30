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

// ── Client forms (`/public/client-forms/:token`) ─────────────────────────────

export type ClientFormKind =
    | "FICHE"
    | "MANDATE_DETAILS"
    | "VIEWING_FEEDBACK"
    | "OFFER"
    | "RENTAL_APPLICATION"
    | "GUEST_CHECKIN";

export type ClientType = "INDIVIDUAL" | "COMPANY";

export type RequestTimeframe = "WITHIN_1_MONTH" | "MONTHS_1_3" | "MONTHS_3_6" | "MONTHS_6_12" | "LATER";

/** The fiche fields a client can fill in. `phone` is a list: a client can have several. */
export interface FicheClientFields {
    firstName?: string | null;
    lastName?: string | null;
    sex?: "MALE" | "FEMALE" | null;
    job?: string | null;
    cin?: string | null;
    maritalStatus?: "MARRIED" | "SINGLE" | "OTHER" | null;
    companyName?: string | null;
    tradeName?: string | null;
    legalForm?: string | null;
    ice?: string | null;
    rc?: string | null;
    rcCity?: string | null;
    taxId?: string | null;
    website?: string | null;
    phone?: string[] | null;
    email?: string | null;
    addressLine?: string | null;
    addressCity?: string | null;
    postalCode?: string | null;
    /** ISO 3166-1 alpha-2. */
    country?: string | null;
}

export type FicheClientField = keyof FicheClientFields;

/** What the client is looking for. Money and areas are numeric strings. */
export interface FicheRequestFields {
    transactionType?: CatalogueTransactionType;
    categories?: CatalogueCategory[];
    cities?: string[];
    budgetMin?: string;
    budgetMax?: string;
    currency?: string;
    minBedrooms?: number;
    minBathrooms?: number;
    minTotalArea?: string;
    requiredAmenities?: CatalogueAmenity[];
    isFurnished?: boolean;
    /** `YYYY-MM-DD`. Exclusive with `timeframe`. */
    targetDate?: string;
    timeframe?: RequestTimeframe;
    notes?: string;
}

interface ClientFormBase {
    agency: { name: string; logoUrl: string | null; defaultCurrency: string };
}

/** `GET` for a FICHE: the fields to show, in order, and what is already known. */
export interface FicheFormResponse extends ClientFormBase {
    form: {
        kind: "FICHE";
        requiresConsent: boolean;
        clientType: ClientType;
        isNewClient: boolean;
        includeRequest: boolean;
        expiresAt: string;
        fields: FicheClientField[];
    };
    client: FicheClientFields;
    /** The pre-filled request, or `null` when the form does not ask for one. */
    request: Partial<FicheRequestFields> | null;
}

/** Any other kind — rendered by its own page, not by the fiche form. */
export interface OtherClientFormResponse extends ClientFormBase {
    form: { kind: Exclude<ClientFormKind, "FICHE">; expiresAt: string; requiresConsent: boolean };
}

export type ClientFormResponse = FicheFormResponse | OtherClientFormResponse;

/** `POST` for a FICHE. `request` exactly when the form asks for one. */
export interface FicheSubmission {
    client: FicheClientFields;
    request?: FicheRequestFields;
}
