import type {
    CatalogueAmenity,
    CatalogueCategory,
    CatalogueTransactionType,
    EmploymentStatus,
    GuestIdType,
    LegalStatus,
    RequestTimeframe,
} from "@/types/catalogue.type";

/**
 * Enum values the fiche form offers. They mirror the backend's Prisma enums
 * (docs/API.md, appendix) — labels come from the `clientForm` messages.
 */

export const SEXES = ["MALE", "FEMALE"] as const;
export const MARITAL_STATUSES = ["SINGLE", "MARRIED", "OTHER"] as const;

export const LEGAL_FORMS = [
    "SARL", "SARL_AU", "SA", "SAS", "SNC", "SCS", "SCA", "SCI", "GIE",
    "COOPERATIVE", "ASSOCIATION", "AUTO_ENTREPRENEUR", "SUCCURSALE", "ETABLISSEMENT_PUBLIC", "OTHER",
] as const;

export const TRANSACTION_TYPES: CatalogueTransactionType[] = ["SALE", "RENT", "DAILY_RENT"];

/** The `transactionTypes` message keys, shared with the listing pages. */
export const TRANSACTION_MESSAGE_KEY: Record<CatalogueTransactionType, string> = {
    SALE: "sale",
    RENT: "rent",
    DAILY_RENT: "shortlet",
};

export const CATEGORIES: CatalogueCategory[] = [
    "APARTMENT", "VILLA", "DUPLEX", "MAISON", "RIAD", "STUDIO", "BUREAU", "LOCAL_COMMERCIAL", "TERRAIN", "FERME",
];

/** Amenity -> its `properties.features` message key, shared with the listing pages. */
export const AMENITY_MESSAGE_KEY: Record<CatalogueAmenity, string> = {
    POOL: "hasPool",
    GARDEN: "hasGarden",
    TERRACE: "hasTerrace",
    BALCONY: "hasBalcony",
    OCEAN_VIEW: "hasOceanView",
    ELEVATOR: "hasElevator",
    AIR_CONDITIONING: "hasAirConditioning",
    HEATING: "hasHeating",
    EQUIPPED_KITCHEN: "hasEquippedKitchen",
    SECURITY: "hasSecurity",
    CONCIERGE: "hasConcierge",
    BASEMENT: "hasBasement",
    EASY_ACCESS: "hasEasyAccess",
};

export const TIMEFRAMES: RequestTimeframe[] = ["WITHIN_1_MONTH", "MONTHS_1_3", "MONTHS_3_6", "MONTHS_6_12", "LATER"];

/**
 * Countries offered first: Morocco, then where the agency's clients mostly come
 * from. Names are rendered with `Intl.DisplayNames`, so they need no messages.
 * A record holding a code outside this list still shows it.
 */
export const COUNTRIES = [
    "MA", "FR", "CN", "ES", "BE", "NL", "DE", "IT", "GB", "CH", "PT", "US", "CA",
    "AE", "SA", "QA", "KW", "DZ", "TN", "EG", "SN", "CI", "HK", "TW", "SG", "JP", "KR", "RU", "TR", "SE", "NO", "DK", "IE", "LU", "AU",
] as const;

// ── Other client-form kinds ──────────────────────────────────────────────────

export const EMPLOYMENT_STATUSES: EmploymentStatus[] = [
    "PERMANENT", "FIXED_TERM", "CIVIL_SERVANT", "SELF_EMPLOYED", "STUDENT", "RETIRED", "UNEMPLOYED", "OTHER",
];

export const GUEST_ID_TYPES: GuestIdType[] = ["CIN", "PASSPORT", "RESIDENCE_PERMIT", "OTHER"];

export const LEGAL_STATUSES: LegalStatus[] = ["TITRE", "REQUISITION", "NON_TITRE"];
