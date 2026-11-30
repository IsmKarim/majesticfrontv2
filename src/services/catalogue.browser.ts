import { siteConfig } from "@/config/site";
import type { CatalogueContactInput, CatalogueErrorEnvelope, CatalogueLanguage } from "@/types/catalogue.type";

/**
 * The public catalogue calls that must leave from the visitor's browser, not
 * from our server.
 *
 * Both are rate limited per client IP (contact 5/min, views 60/min). Proxied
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

/** A refused contact request. `status` 429 means the visitor is sending too fast. */
export class ContactError extends Error {
    readonly status: number;
    readonly details?: Record<string, unknown>;

    constructor(status: number, message: string, details?: Record<string, unknown>) {
        super(message);
        this.name = "ContactError";
        this.status = status;
        this.details = details;
    }
}

/** Lands in the agency's lead inbox. Resolves to the new message's id. */
export async function sendContactMessage(input: CatalogueContactInput): Promise<string> {
    const res = await fetch(url("public/contact"), {
        method: "POST",
        headers,
        body: JSON.stringify(input),
    });

    if (!res.ok) {
        const body = (await res.json().catch(() => null)) as Partial<CatalogueErrorEnvelope> | null;
        throw new ContactError(res.status, body?.message ?? `Contact request failed: ${res.status}`, body?.details);
    }

    const { id } = (await res.json()) as { received: true; id: string };
    return id;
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
