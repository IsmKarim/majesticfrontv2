import type { CatalogueLanguage } from "./catalogue.type";

/**
 * The public booking routes (docs/API.md, "Booking (public)"). The API does not
 * publish response schemas for these yet, so anything not spelled out in the
 * prose is optional here and read defensively.
 */

export type BookingLocationMode = "AGENCY" | "VISITOR_ADDRESS" | "PHONE" | "VIDEO";

/** Something a visitor can book with an agent: a visit, a call, a valuation… */
export interface BookingType {
    slug: string;
    name: string;
    description?: string | null;
    kind?: string;
    durationMinutes: number;
    locationMode?: BookingLocationMode;
}

/** An agent's public profile and what can be booked with them. */
export interface BookableAgent {
    slug: string;
    firstName?: string | null;
    lastName?: string | null;
    displayName?: string | null;
    name?: string | null;
    title?: string | null;
    bio?: string | null;
    languages?: CatalogueLanguage[];
    photoUrl?: string | null;
    timeZone?: string;
    types: BookingType[];
}

export interface BookingSlots {
    /** The agent's clock: days and times are shown in it. */
    timeZone: string;
    durationMinutes: number;
    /** `date` is `YYYY-MM-DD` on the agent's clock; `slots` are ISO instants. */
    days: { date: string; slots: string[] }[];
}

export interface CreateBookingInput {
    agentSlug: string;
    typeSlug: string;
    /** One of the starts the slots call offered. */
    startsAt: string;
    firstName: string;
    lastName?: string;
    phone: string;
    email: string;
    notes?: string;
    /** Required by a type held at the visitor's. */
    visitorAddress?: string;
    listingId?: string;
    lang?: CatalogueLanguage;
}

export interface BookingConfirmation {
    id: string;
    startsAt: string;
    endsAt: string;
    timeZone: string;
    manageToken: string;
    manageUrl?: string | null;
}

/** What the manage link (`/rdv/{token}`) shows. */
export interface Booking {
    status: string;
    startsAt: string;
    endsAt: string;
    timeZone: string;
    location?: string | null;
    /** False once the meeting is cancelled, done or has started. */
    canChange: boolean;
    agent?: Partial<BookableAgent> | null;
    type?: Partial<BookingType> | null;
    visitor?: { firstName?: string | null; lastName?: string | null } | null;
    cancelledBy?: string | null;
}

/** "Sara Alaoui", whichever name fields the API sent. */
export function agentName(agent?: Partial<BookableAgent> | null): string {
    if (!agent) return "";
    return (
        agent.displayName ||
        agent.name ||
        [agent.firstName, agent.lastName].filter(Boolean).join(" ")
    );
}
