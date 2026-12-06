import { cityName } from "@/config/propertyOptions";
import type { PropertyQuery } from "./property.query";

/**
 * What a search is about, as the values of the `properties.list.heading`
 * message: "Villas à vendre à Mehdia". Null when nothing narrows the search —
 * the page then keeps its general title.
 */
export function searchHeadingValues(
    query: Pick<PropertyQuery, "propertyType" | "transactionType" | "city">,
): { type: string; intent: string; hasCity: string; city: string } | null {
    const { propertyType, transactionType, city } = query;
    if (!propertyType && !transactionType && !city) return null;

    return {
        // "any" falls to the messages' `other` branch: "Biens immobiliers".
        type: propertyType ?? "any",
        intent: transactionType ?? "any",
        hasCity: city ? "yes" : "no",
        city: city ? cityName(city) : "",
    };
}
