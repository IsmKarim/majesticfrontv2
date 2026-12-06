import { siteConfig } from "@/config/site";
import type {
    CatalogueContactInput,
    CatalogueErrorEnvelope,
    CatalogueLanguage,
    ClientFormResponse,
    ClientFormSubmission,
    GuestIdScanResult,
} from "@/types/catalogue.type";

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
