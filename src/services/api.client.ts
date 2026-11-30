import "server-only";

import { siteConfig } from "@/config/site";
import type { CatalogueErrorEnvelope } from "@/types/catalogue.type";

/**
 * Thrown for any non-2xx response. A plain Error subclass rather than a wrapper
 * object so it survives `throw`/`catch` across the service layer, while the data
 * we hand back to callers stays a plain serializable object — a hard requirement
 * for anything returned from a `use cache` scope.
 */
export class ApiError extends Error {
    readonly status: number;
    readonly path: string;
    /** The envelope's `code` (`NOT_FOUND`, `VALIDATION_FAILED`…), when the body carried one. */
    readonly code?: string;

    constructor(status: number, path: string, message?: string, code?: string) {
        super(message ?? `API request failed: ${status} ${path}`);
        this.name = "ApiError";
        this.status = status;
        this.path = path;
        this.code = code;
    }
}

/**
 * `siteConfig.api.baseUrl` falls back to the relative "/api". Server-side fetch
 * needs an absolute URL, so resolve relative bases against the site origin.
 */
function resolveBaseUrl(): string {
    const base = siteConfig.api.baseUrl;
    if (/^https?:\/\//i.test(base)) return base.replace(/\/$/, "");
    return `${siteConfig.url.replace(/\/$/, "")}/${base.replace(/^\//, "")}`;
}

function buildUrl(path: string, search?: URLSearchParams): string {
    const url = `${resolveBaseUrl()}/${path.replace(/^\//, "")}`;
    const qs = search?.toString();
    return qs ? `${url}?${qs}` : url;
}

/** Reads the API's error envelope, tolerating a body that isn't one. */
async function toApiError(res: Response, path: string): Promise<ApiError> {
    const body = (await res.json().catch(() => null)) as Partial<CatalogueErrorEnvelope> | null;
    return new ApiError(res.status, path, body?.message, body?.code);
}

/**
 * Typed GET returning parsed JSON. Deliberately native `fetch`: Next patches it
 * for per-render request memoization and dev-time fetch logging, neither of which
 * an HTTP-adapter client like axios participates in.
 *
 * Every request carries the agency's public key — the only surface this site
 * talks to is the public catalogue, which refuses anything without it.
 */
export async function apiGet<T>(
    path: string,
    options: { search?: URLSearchParams; init?: RequestInit } = {},
): Promise<T> {
    const url = buildUrl(path, options.search);

    const res = await fetch(url, {
        ...options.init,
        headers: {
            Accept: "application/json",
            "X-Agency-Key": siteConfig.api.agencyKey,
            ...options.init?.headers,
        },
        signal: AbortSignal.timeout(siteConfig.api.timeout),
    });

    if (!res.ok) throw await toApiError(res, path);

    // A 200 HTML page means NEXT_PUBLIC_API_URL points at a website, not the API.
    // Say so instead of letting res.json() fail with "Unexpected token '<'".
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("json")) {
        throw new ApiError(
            res.status,
            path,
            `Expected JSON from ${url} but got "${contentType || "no content type"}". ` +
                `Check NEXT_PUBLIC_API_URL (currently "${siteConfig.api.baseUrl}").`,
        );
    }

    return (await res.json()) as T;
}

/** Paginated envelope every list endpoint returns. */
export interface Paginated<T> {
    items: T[];
    total: number;
    page: number;
    pageSize: number;
    totalPages: number;
}
