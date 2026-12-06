# Deploying Majestic Keys

Next.js 16.3.3, App Router, Cache Components (PPR) enabled. Node **>= 20.9**.

```bash
npm ci
npm run typecheck && npm run lint && npm run build
npm run start          # honours $PORT, defaults to 3000
```

---

## 1. Blockers — do not go live until these are done

These are content and ops decisions, not code. Each one causes real damage in production.

### 1.1 Placeholder business data is being published as structured data

`src/config/site.ts` still carries filler:

| Field | Current value | Problem |
|---|---|---|
| `contact.phone` / `contact.whatsapp` | `+1 (555) 123-4567` | US fictional number for a Moroccan agency |
| `contact.address.street` | `123 Luxury Boulevard` | Not a real address |

This is not cosmetic. `src/app/[locale]/layout.tsx` emits it inside the
`RealEstateAgent` JSON-LD block on **every page**, so Google ingests the fake
phone and address as the business's verified contact details. It also renders in
the footer and on `/contact`. Fix before the first crawl.

### 1.2 Contact and newsletter forms silently discard submissions

**Contact — resolved.** `/contact` posts to the catalogue's `POST /public/contact`
from the visitor's browser (`src/services/catalogue.browser.ts`), so leads land
in the agency's NovaHousing inbox. It must stay a browser call: the endpoint is
rate limited per client IP (5/min), and proxied through a Server Action every
visitor would share the server's IP.

**Newsletter — still open.** `src/features/newsletter/newsletterSection.tsx`
sets `submitted` and clears the input; nothing is sent. The catalogue has no
newsletter endpoint. Wire it to a mailing provider or hide it.

### 1.3 Property imagery is missing and the hero is 12 MB

- **35 of the 38** image paths in `src/types/property.type.ts` have no file in
  `public/`. Only `riad.jpg`, `villa.jpg` and `villa2.jpg` exist, so most listing
  cards and every gallery render broken images today.
- `public/images/properties/hero.png` is **12 MB**, loaded on the landing page
  above the fold. `public/` totals 25 MB across 12 files.

Re-encode the hero to WebP/AVIF at a sane resolution (target under 300 KB)
before launch. This is the single biggest Largest Contentful Paint cost on the
site. `images.formats` already prefers AVIF/WebP for anything routed through
`next/image`.

When real photography moves to a CDN, add its hostname to
`images.remotePatterns` in `next.config.ts` (currently `[]`) or `next/image`
will reject it at runtime.

### 1.4 Translations — resolved, but review the English copy

~~`/en` serves French content.~~ The site is now fully localized: every
user-facing string outside property data comes from `src/messages/{fr,en}.json`
(296 keys each, verified at parity with no empty values). Rendered output was
checked for both locales with zero cross-contamination in either direction.

Two things still need a human:

- **The English copy is a first-pass translation, not a native-speaker review.**
  Marketing headlines especially (`home.hero`, `services.section.title`) deserve
  a proper pass before launch.
- **`src/app/global-error.tsx` stays French-only.** It replaces the entire
  document when the root layout itself fails, so no i18n provider is mounted and
  no locale is knowable. This is the one intentional exception.

**Chinese (`/zh`, Simplified) was added** for the agency's Chinese clients:
`src/messages/zh.json` is at parity with `fr`/`en`. Same caveat as English: it is
a first-pass translation and needs a native-speaker review before launch,
headlines and the SEO block especially. Chinese headings use Noto Serif SC
(loaded only on pages that contain Chinese characters), and italics are
switched off under `:lang(zh)`.

**The PDF brochure is not yet Chinese.** Its vendored Cormorant fonts have no
CJK glyphs, so `/zh` visitors get the French brochure. To fix it, register a
Simplified Chinese static TTF (e.g. Noto Serif SC Regular/SemiBold, ~10 MB
each) in `src/features/brochure/brochureTheme.ts` and drop the `zh` exception
in `src/app/api/properties/[slug]/brochure/route.tsx`.

Property titles and descriptions come from the catalogue in the visitor's
language (`?lang=FR|EN|ZH`) when the agency has saved a translation, and in
the original language otherwise.

### 1.5 Set the environment variables

See `.env.example`. Three are required:

| Variable | Why |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | Canonical origin. Drives canonicals, hreflang, sitemap, JSON-LD. |
| `NEXT_PUBLIC_API_URL` | NovaHousing API origin, e.g. `http://localhost:8080` in development. |
| `NEXT_PUBLIC_AGENCY_KEY` | The agency's public key, sent as `X-Agency-Key`. **Unset, every property page silently serves the mock listings.** |

The agency key is not a secret — the browser needs it for the contact form and
the page-view beacon, and it only selects which agency's public data comes back.

`NEXT_PUBLIC_*` values are **inlined at build time**. Changing one requires a
rebuild, not a restart. Never put a secret behind that prefix.

**Preview and staging must override `NEXT_PUBLIC_SITE_URL`.** Otherwise every
preview deploy emits `https://majestickeys.com` canonicals and invites Google to
index the wrong host.

---

## 2. The data layer and the catalogue API

Listings come from the NovaHousing **public catalogue** (`docs/API.md`, section
*Public catalogue*) behind a single seam: **`src/services/properties.adapter.ts`**.
It maps catalogue responses onto the `Property` shape the pages render, and
falls back to `mockProperties` when `NEXT_PUBLIC_AGENCY_KEY` is unset.

| Site function | Catalogue call |
|---|---|
| `fetchProperties` (`/properties`, home "latest") | `GET /public/listings` |
| `fetchFeaturedProperties` | `GET /public/listings?sort=newest` — the catalogue has no featured flag |
| `fetchPropertyBySlug` | `GET /public/properties/:slug` (404 maps to `null`) |
| `fetchPropertySlugs` (sitemap, static params) | pages through `GET /public/listings`, first 1,000 listings |
| Contact form | `POST /public/contact` (browser) |
| Property page view | `POST /public/properties/:slug/view` (browser, once per tab session) |
| Client form link `/fiche/{token}` | `GET` / `POST /public/client-forms/:token` (browser) |
| Guest check-in ID scan | `POST /public/client-forms/:token/id-scan` (browser, multipart) |

**Client form links.** The back office sends clients `{websiteUrl}/fiche/{token}`
(`src/app/[locale]/fiche/[token]`), so the agency's `websiteUrl` in NovaHousing
must be this site's origin. The page loads and submits entirely in the browser
(the token is a credential, and the client's details must never enter the server
cache) and is `noindex`. It renders by the form's kind
(`src/features/clientForm/`): `FICHE`, `MANDATE_DETAILS`, `VIEWING_FEEDBACK`,
`OFFER`, `RENTAL_APPLICATION`, `GUEST_CHECKIN` (with an optional ID scan per
guest) and `REVIEW_REQUEST`. A kind the API adds later opens a polite "contact
your advisor" notice until it is built here. A link whose subject moved on (a
mandate signed, a stay cancelled, a deal closed) answers 410 and shows a
"form closed" notice.

Every read sends `?lang=` from the site locale (`fr` → `FR`, `en` → `EN`), so
property titles and descriptions are served translated when the agency has a
translation.

Limits of the catalogue the UI still exposes:

- **No `neighborhood`, `bathrooms` or `equipped` filter.** The catalogue has
  none, and filtering one fetched page would break the totals and paging. The
  search bar hides those three controls whenever the catalogue is the source
  (`isCatalogueEnabled()` in `src/config/site.ts`); old URLs carrying them are
  ignored.
- **`category` takes one value.** `house` filters on `MAISON` only (not
  `DUPLEX`/`RIAD`), `appartment` on `APARTMENT` only (not `STUDIO`).
- **Sorts** are `newest`, `price-asc`, `price-desc`; `pageSize` is capped at 20.
- **A property with two live listings** (e.g. a sale and a holiday let) shows
  its most recently published one on the detail page.

### Cache invalidation

Reads are cached via `use cache` with tags declared in
`src/services/properties.service.ts`:

- `properties` — everything
- `properties:featured`
- `property:<slug>`

When the CMS or admin publishes a change, call `updateTag()` from a Server
Action or Route Handler. Without that, edits take up to `cacheLife('hours')`
(listings) or `cacheLife('days')` (a single listing) to appear.

---

## 3. Hosting

**Production runs on the NovaHousing server under pm2 and nginx, deployed
automatically from `master`: see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).**
The notes below are general.

Any Node host works. **Do not** use `output: 'export'` — Cache Components, PPR
streaming and the i18n proxy all require a running server.

- **Vercel** — zero config. PPR and tag revalidation are natively supported.
- **Docker / self-host** — add `output: 'standalone'` to `next.config.ts`, then
  copy `.next/standalone`, `.next/static` and `public/` into the image.

One caveat for multi-replica deployments: `use cache` uses a per-instance
in-memory LRU by default, so each replica caches independently and `updateTag`
only invalidates the instance that handled the call. Configure a shared cache
handler (`cacheHandlers`) backed by Redis if you run more than one instance.

`src/proxy.ts` (next-intl middleware) must run on every request — it performs
locale resolution and redirects.

---

## 4. Already handled

- **Security headers** — `next.config.ts` sets `X-Content-Type-Options`,
  `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` and a two-year
  `Strict-Transport-Security`. `poweredByHeader` is off. All verified live
  against `npm run start`.
- **No CSP yet, deliberately.** Chakra emits inline styles and Next injects
  inline bootstrap scripts, so a useful CSP needs nonce plumbing through
  `src/proxy.ts`. Adding a naive `default-src 'self'` will white-screen the app.
- **Dependencies** — `npm audit --omit=dev` reports **0 vulnerabilities**.
  Next moved 16.2.1 → 16.3.3 to clear a HIGH advisory
  ([GHSA-mg66-mrh9-m8jx](https://github.com/advisories/GHSA-mg66-mrh9-m8jx)):
  DoS via connection exhaustion, applying specifically to apps with Cache
  Components enabled. `next-intl` was patched for an open redirect.
- **Error handling** — `src/app/[locale]/error.tsx` (route boundary),
  `src/app/global-error.tsx` (root layout failures, self-contained styles),
  `src/app/[locale]/not-found.tsx`.
- **Status codes verified** — `/properties/nope` and `/totally-bogus-path` both
  return a hard **404**, not a soft 200.

  > A `loading.tsx` under `properties/[slug]` was tried and removed: it flushes
  > the streamed shell with a 200 before `notFound()` runs, turning every
  > delisted listing into a soft 404. Don't add one back to that route.

- **SEO** — per-listing titles, descriptions and canonicals;
  `RealEstateListing` JSON-LD with offers; sitemap including all property URLs
  with hreflang; crawlable `<a>` pagination; `robots: index:false` on
  non-available listings.

---

## 5. Not wired up

- **Analytics.** `NEXT_PUBLIC_GA_ID` is wired: the root layout renders
  `<GoogleAnalytics>` from `@next/third-parties` when it is set.
  `NEXT_PUBLIC_FB_PIXEL_ID` and `NEXT_PUBLIC_HOTJAR_ID` are read into
  `siteConfig.analytics` but nothing renders them; setting them does nothing today.
- **Error reporting.** Both error boundaries only `console.error`. Wire Sentry
  or equivalent — otherwise production failures are invisible.
- **`og-image.jpg` does not exist.** `siteConfig.ogImage` points at
  `/og-image.jpg`, which is absent from `public/`. Nothing consumes it today
  (`layout.tsx` uses `/images/properties/riad.jpg`), so no link preview is
  currently broken — but add a real 1200×630 asset before relying on it.
- **CI does not lint.** `.github/workflows/ci.yml` runs install, typecheck and
  build; `npm run lint` is left out until the errors below are fixed.
- **Pre-existing lint errors: 9**, all in untouched UI files
  (`glassSelect`, `glassSlider`, `reveal`, `switchInput`, `socialMediaBar`,
  `uncontrolledSelect`, `GalleryCarousel`) — mostly `no-explicit-any` plus two
  React Compiler complaints. `next build` does not fail on them.
