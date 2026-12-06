import { siteConfig } from "@/config/site";
import type {
    CatalogueContactInput,
    CatalogueErrorEnvelope,
    CatalogueLanguage,
    ClientFormResponse,
    ClientFormSubmission,
    GuestIdScanResult,
} from "@/types/catalogue.type";
import type {
    BookableAgent,
    Booking,
    BookingConfirmation,
    BookingSlots,
    CreateBookingInput,
} from "@/types/booking.type";

/**
 * The public catalogue calls that must leave from the visitor's browser, not
 * from our server.
 *
 * All are rate limited per client IP (contact 5/min, views 60/min, client
 * forms 20/min). Proxied
 * through Next, every visitor would share the server's IP and the whole site
 * would get five enquiries a minute. CORS on `/public/*` accepts any origin, and
 * the agency key is public by design, so calling the API directly is safe.
 */

function url(path: string): string {
    return `${siteConfig.api.baseUrl.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;
}

const headers = {
    "Content-Type": "application/json",
    "X-Agency-Key": siteConfig.api.agencyKey,
};

/**
 * A refused public request. `status` 429 means the visitor is sending too fast;
 * `details` carries the API's per-field reasons on a 422.
 */
export class PublicApiError extends Error {
    readonly status: number;
    readonly details?: Record<string, unknown>;

    constructor(status: number, message: string, details?: Record<string, unknown>) {
        super(message);
        this.name = "PublicApiError";
        this.status = status;
        this.details = details;
    }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(url(path), { ...init, headers });

    if (!res.ok) {
        const body = (await res.json().catch(() => null)) as Partial<CatalogueErrorEnvelope> | null;
        throw new PublicApiError(res.status, body?.message ?? `Request failed: ${res.status}`, body?.details);
    }

    return (await res.json()) as T;
}

/** Lands in the agency's lead inbox. Resolves to the new message's id. */
export async function sendContactMessage(input: CatalogueContactInput): Promise<string> {
    const { id } = await request<{ received: true; id: string }>("public/contact", {
        method: "POST",
        body: JSON.stringify(input),
    });
    return id;
}

/**
 * A form an agent sent the client (`{websiteUrl}/fiche/{token}`). 404: not this
 * agency's, or no such link. 410: used, revoked or expired —
 * `details.status` says which.
 */
export function openClientForm(token: string): Promise<ClientFormResponse> {
    return request(`public/client-forms/${encodeURIComponent(token)}`, { cache: "no-store" });
}

/**
 * Sends the client's answers back — the body is the form's kind's. Spends the
 * link. 410 also when what the form is about moved on (a mandate signed, a
 * stay cancelled, a deal closed).
 */
export async function submitClientForm(token: string, body: ClientFormSubmission): Promise<void> {
    await request(`public/client-forms/${encodeURIComponent(token)}`, {
        method: "POST",
        body: JSON.stringify(body),
    });
}

/**
 * A GUEST_CHECKIN form only: reads a guest's ID document (`front`, and the
 * `back` of a card that carries its MRZ there). JPEG, PNG or WebP, 8 MB each.
 * Nothing is stored — the answer pre-fills a guest row the client checks.
 * Rate limited per IP (10/min).
 */
export async function scanGuestId(token: string, front: File, back?: File): Promise<GuestIdScanResult> {
    const body = new FormData();
    body.append("front", front);
    if (back) body.append("back", back);
    // No Content-Type: the browser sets the multipart boundary itself.
    const res = await fetch(url(`public/client-forms/${encodeURIComponent(token)}/id-scan`), {
        method: "POST",
        headers: { "X-Agency-Key": siteConfig.api.agencyKey },
        body,
    });
    if (!res.ok) {
        const err = (await res.json().catch(() => null)) as Partial<CatalogueErrorEnvelope> | null;
        throw new PublicApiError(res.status, err?.message ?? `Request failed: ${res.status}`, err?.details);
    }
    return (await res.json()) as GuestIdScanResult;
}

/**
 * Counts one visit to a property page for the agency's listing statistics.
 * Pages are served from cache, so the server never sees most visits — this is
 * the only signal. Once per property per tab session; failures are swallowed,
 * a lost view must never surface to the visitor.
 *
 * `fetch` with `keepalive` rather than `navigator.sendBeacon`, which cannot set
 * the `X-Agency-Key` header.
 */
export function recordPageView(slug: string, options: { listingId?: string; lang?: CatalogueLanguage } = {}): void {
    if (!siteConfig.api.agencyKey) return;

    const key = `viewed:${slug}`;
    try {
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, "1");
    } catch {
        // Storage blocked (private mode, disabled cookies): send anyway — the
        // backend already drops a repeat visit within 30 minutes.
    }

    const utmSource = new URLSearchParams(location.search).get("utm_source") ?? undefined;

    fetch(url(`public/properties/${encodeURIComponent(slug)}/view`), {
        method: "POST",
        keepalive: true,
        headers,
        body: JSON.stringify({
            listingId: options.listingId,
            referrer: document.referrer || undefined,
            utmSource,
            lang: options.lang,
        }),
    }).catch(() => {});
}

// ── Booking ──────────────────────────────────────────────────────────────────
// Rate limited per visitor IP like the rest (reads 60/min; booking, cancelling
// and moving 5/min each). Every route is 404 when the agency's plan has no
// calendar.

/** The agents a visitor can book, each with their bookable types. */
export async function listBookableAgents(): Promise<BookableAgent[]> {
    const res = await request<{ items?: BookableAgent[] } | BookableAgent[]>("public/agents", { cache: "no-store" });
    return Array.isArray(res) ? res : (res.items ?? []);
}

/** The free starts for one type, `from`/`to` as `YYYY-MM-DD` (31 days at most). */
export function getBookingSlots(agentSlug: string, typeSlug: string, from: string, to: string): Promise<BookingSlots> {
    const search = new URLSearchParams({ from, to });
    return request(
        `public/agents/${encodeURIComponent(agentSlug)}/types/${encodeURIComponent(typeSlug)}/slots?${search}`,
        { cache: "no-store" },
    );
}

/** 409 with `details.reason: "SLOT_TAKEN"` when someone else got there first. */
export function createBooking(input: CreateBookingInput): Promise<BookingConfirmation> {
    return request("public/bookings", { method: "POST", body: JSON.stringify(input) });
}

/** 404: no such booking. */
export function getBooking(token: string): Promise<Booking> {
    return request(`public/bookings/${encodeURIComponent(token)}`, { cache: "no-store" });
}

/** 410 once the meeting can no longer change. */
export async function cancelBooking(token: string, reason?: string): Promise<void> {
    await request(`public/bookings/${encodeURIComponent(token)}/cancel`, {
        method: "POST",
        body: JSON.stringify(reason ? { reason } : {}),
    });
}

/** 409 when the new start is not an offered one; 410 once it can no longer change. */
export async function rescheduleBooking(token: string, startsAt: string): Promise<void> {
    await request(`public/bookings/${encodeURIComponent(token)}/reschedule`, {
        method: "POST",
        body: JSON.stringify({ startsAt }),
    });
}

/** The `.ics` for a booking. Needs no key, so it works as a plain link. */
export function bookingCalendarUrl(token: string): string {
    return url(`public/bookings/${encodeURIComponent(token)}/calendar.ics`);
}

// ── Site-view beacon ─────────────────────────────────────────────────────────

/** The pages the agency's website analytics tell apart. Never a property's. */
export type SitePage = "HOME" | "SEARCH" | "COLLECTION" | "TEAM" | "CONTACT" | "TESTIMONIALS" | "ABOUT" | "LEGAL" | "OTHER";

/** Where the visitor came from: the outside world first, then the page before. */
let previousPage: string | undefined;

/**
 * Counts one page shown, for the agency's website analytics — every page but a
 * property's, which sends `recordPageView` instead (the API adds the two up).
 * Call it on load and after each client-side navigation. Failures are
 * swallowed; the API itself ignores a repeat within 30 minutes.
 */
export function recordSiteView(page: SitePage, lang?: CatalogueLanguage): void {
    if (!siteConfig.api.agencyKey) return;

    const referrer = previousPage ?? (document.referrer || undefined);
    previousPage = location.href;
    const utmSource = new URLSearchParams(location.search).get("utm_source") ?? undefined;

    fetch(url("public/site/view"), {
        method: "POST",
        keepalive: true,
        headers,
        body: JSON.stringify({ page, path: location.pathname, referrer, utmSource, lang }),
    }).catch(() => {});
}

/** A property page navigated to counts as the previous page for the next beacon. */
export function noteSitePage(): void {
    previousPage = location.href;
}
