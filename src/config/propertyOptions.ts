/**
 * Plain option data, free of any UI dependency.
 *
 * Kept separate from `data.ts` because that module calls Chakra's
 * `createListCollection()` at module scope, which is client-only. The query
 * schema and the service layer both need these values on the server, so they
 * import from here instead.
 */

export const PROPERTYTYPES = [
    { value: 'villa', label: 'Villa' },
    { value: 'appartment', label: 'Appartment' },
    { value: 'house', label: 'Maison et Duplex' },
    { value: 'land', label: 'Terrain' },
    { value: 'commercial', label: 'Magasin Commercial' },
    { value: 'business', label: 'Bureau et Plateau' },
    { value: 'other', label: 'Autre' },
] as const;

export const TRANSACTIONTYPES = [
    { value: 'sale', label: 'Vente' },
    { value: 'rent', label: 'Location' },
    { value: 'shortlet', label: 'Location de Vacances' },
] as const;

export const CITIES = [
    { label: "Kénitra", value: "kenitra" },
    { label: "Mehdia", value: "mehdia" },
    { label: "Plage des Nations", value: "plage-des-nations" },
];

/**
 * URLs carry city slugs ("kenitra"); the catalogue matches the stored name
 * exactly, case aside — accents count, so "Kenitra" finds nothing where
 * "Kénitra" does. An unknown slug is passed through as typed.
 */
export function cityName(slug: string): string {
    return CITIES.find((c) => c.value === slug.toLowerCase())?.label ?? slug;
}

/** "Kénitra" and "kenitra" alike: lower case, accents dropped. */
export function foldCity(name: string): string {
    return name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * Categories arrive as the catalogue's enum (`APARTMENT`, `RIAD`…) — or, from
 * the mocks, as display labels — while URLs, filters and translation keys use
 * the coarser slugs above. Shared by the data adapter and the UI so both agree
 * on the mapping.
 */
const CATEGORY_TO_TYPE: Record<string, string> = {
    APARTMENT: "appartment",
    STUDIO: "appartment",
    VILLA: "villa",
    DUPLEX: "house",
    MAISON: "house",
    RIAD: "house",
    TERRAIN: "land",
    LOCAL_COMMERCIAL: "commercial",
    BUREAU: "business",
    FERME: "other",
    Apartment: "appartment",
    Studio: "appartment",
    Penthouse: "appartment",
    Villa: "villa",
    Riad: "house",
    House: "house",
    Land: "land",
    Office: "business",
    Commercial: "commercial",
};

export function categoryToPropertyType(category: string): string {
    return CATEGORY_TO_TYPE[category] ?? "other";
}

/**
 * Slug -> every catalogue category it covers, the main one first. The
 * catalogue's `category` filter takes several values and matches any of them,
 * so "house" finds MAISON, DUPLEX and RIAD. Mirrors `CATEGORY_TO_TYPE` above.
 */
export const PROPERTY_TYPE_TO_CATEGORIES: Record<string, readonly string[]> = {
    villa: ["VILLA"],
    appartment: ["APARTMENT", "STUDIO"],
    house: ["MAISON", "DUPLEX", "RIAD"],
    land: ["TERRAIN"],
    commercial: ["LOCAL_COMMERCIAL"],
    business: ["BUREAU"],
    other: ["FERME"],
};

/** Slug -> the catalogue's `transactionType`. */
export const TRANSACTION_TO_API: Record<string, string> = {
    sale: "SALE",
    rent: "RENT",
    shortlet: "DAILY_RENT",
};

/** "Sale" | "sale" -> "sale". Normalises the mocks' capitalised values. */
export function normalizeTransactionType(value: string): string {
    return value.toLowerCase();
}
