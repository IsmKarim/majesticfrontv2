# NovaHousing API Reference

Base URL in development: `http://localhost:8080`

> **This document and the OpenAPI spec divide the work.**
>
> `/docs` (or [docs/openapi.json](openapi.json)) is the **field-level contract**:
> every route, parameter, request body and error, generated from the code and
> checked by `scripts/verify-openapi.sh`, so it cannot drift.
>
> This document is the **reasoning**: why money is a numeric string, why `sort`
> is a token rather than a field name, why a cross-agency read answers 404 and
> never 403 — none of which a generator can know. It does not repeat field
> tables the spec already guarantees.
>
> Neither is complete alone. The spec does not yet specify **response bodies**
> (that is a second pass) and cannot see `/api/auth/*`, which better-auth serves
> as Express middleware — both are described here instead.
>
> Run `pnpm docs:openapi` after changing a route. CI fails if you forget.

---

## Conventions

### Wire types

| Concept | On the wire | Why |
|---|---|---|
| Money, areas, percentages | numeric **string** — `"4500000.00"` | Postgres `Decimal`; a JS float would silently lose precision |
| Counts (bedrooms, floors, year) | **number** — `4` | Postgres `Int`. `"4"` is coerced; `3.5` is rejected |
| Dates | ISO 8601 string | |
| Ids | cuid strings | except `AgencyCity.code`, which is `"KEN"` |

### Pagination & sorting

**Every list endpoint returns the same envelope** — properties, listings, members, clients, contact messages, the admin lists, the public catalogue and image galleries:

```json
{ "items": [], "page": 1, "limit": 25, "total": 0, "totalPages": 1 }
```

`totalPages` is at least 1 — an empty list is one empty page, so "page 1 of N" always reads sensibly.

| Query | Notes |
|---|---|
| `page` | 1-based, default 1 |
| `limit` | 1..100, default 25 (public catalogue 20) |
| `limit=all` | The whole list. **Back office and admin only** — the public catalogue returns 422, since its key ships in a browser bundle and an unbounded catalogue is a free scrape |
| `sort` | A named token, per resource. An unknown one returns 422 naming the valid options |

Sort tokens available today:

| Resource | Tokens | Default |
|---|---|---|
| `/properties` | `newest` `oldest` `ref_asc` `title_asc` | `newest` |
| `/listings` | `newest` `oldest` `price_asc` `price_desc` `published` `most_viewed` | `newest` |
| `/clients` | `newest` `oldest` `name_asc` `name_desc` | `name_asc` |
| `/contact-messages` | `newest` `oldest` | `newest` |
| `/members` | `joined` `newest` | `joined` |
| `/admin/*` | `newest` `oldest` | `newest` |
| `/public/listings` | `newest` `price_asc` `price_desc` | `newest` |

`sort` is a **token, not a field name** — a token maps server-side to any multi-key order, so richer criteria can be added later without changing the contract. It is also an allowlist: an arbitrary column can never be ordered by.

> Image galleries carry the envelope but are never paged — they are bounded at 50 per property and a detail page needs all of them.

### Error envelope

Every error — including framework ones — is normalised to:

```json
{
  "statusCode": 422,
  "code": "VALIDATION_FAILED",
  "message": "Validation failed",
  "details": { "bedrooms": ["bedrooms must be an integer number"] },
  "timestamp": "2026-08-26T12:00:00.000Z",
  "path": "/properties"
}
```

| `code` | HTTP | Meaning |
|---|---|---|
| `VALIDATION_FAILED` | **422** | Bad or unknown body field. **Not 400**. Also a schema rule the service missed: `details.constraint` names the CHECK, never the values |
| `NOT_FOUND` | 404 | Missing — *or* outside your agency |
| `UNAUTHORIZED` | 401 | Not signed in, on any back-office route; or a session cookie whose session was revoked (password reset, sign-out everywhere), in which case the response also clears the cookies. Send the user to sign in |
| `FORBIDDEN` | 403 | Signed in but not allowed: no agency selected, bad key, missing permission |
| `CROSS_ORIGIN_REQUEST` | 403 | A `POST`, `PUT`, `PATCH` or `DELETE` sent by a browser from a page that is not the back office (its `Origin` is not in `TRUSTED_ORIGINS`). Only `/public` is exempt (`/admin` is checked, because an operator's session cookie reaches it); requests with no `Origin` (curl, servers) pass |
| `CONFLICT` | 409 | Uniqueness or state conflict |
| `HTTP_ERROR` | varies | Framework-level (401 unauthenticated, 429 throttled) |
| `INTERNAL_ERROR` | 500 | Bug. Never leaks internals |

**Cross-agency resources answer `404`, never `403`** — you cannot use the API to discover that another agency's records exist.

**Unknown body fields are rejected.** The global pipe runs `whitelist` + `forbidNonWhitelisted`, so sending a server-controlled field (`agencyId`, `propertyRef`, `slug`, `status`) returns 422 with `"property <field> should not exist"`.

---

## The three surfaces

| Surface | Authentication | Used by |
|---|---|---|
| **Back office** | session cookie + `X-Active-Agency: <agencyId>` | the agency's staff app |
| **Public** | `X-Agency-Key: <publicKey>` | each agency's front office |
| **Admin** | `X-Admin-Key: <ADMIN_API_KEY>`, **or** the session cookie of a [technical admin](#technical-admins) | scripts and servers; the admin panel |

They are structurally separate: a public request cannot reach a back-office query, and an agency key returns **401** on any back-office route.

---

# Authentication

Handled by Better-Auth under `/api/auth/*`. **There is no self sign-up.** Logins come from [invitations](#members): an agency invites its members, and the operator's bootstrap invites an agency's first owner. Sign-in sets the session cookie:

```http
POST /api/auth/sign-in/email
{ "email": "agent@agency.ma", "password": "…" }
```

**403 `EMAIL_NOT_VERIFIED`** means the address is not verified yet. That refusal also emails a fresh verification link. An accepted invitation verifies the address, so this mainly concerns logins created some other way.

**Forgot password** — better-auth's own routes, wired to the mail outbox:

```http
POST /api/auth/request-password-reset   { "email": "agent@agency.ma" }   → always 200, whether or not the address exists
POST /api/auth/reset-password           { "token": "…", "newPassword": "…" }
```

The emailed link goes through the API and lands on **`APP_URL/reset-password?token=…`**, or `?error=INVALID_TOKEN` when it has expired (after 1 hour) or was already used. A `redirectTo` sent by the client is ignored, so every link lands on that page. The page posts the token with the new password (8–128 characters) to `/api/auth/reset-password`. That ends every session the account had, and marks the address verified.

**Verification** — `POST /api/auth/send-verification-email { "email" }` emails a link (valid 24 hours) that lands on **`APP_URL/email-verified`**, and signs the person in once it is followed (`?error=…` when it fails).

**Invitations** use the same set-a-password route. The link lands on **`APP_URL/accept-invite?token=…`**, valid 7 days (a [technical admin's](#technical-admins) on **`ADMIN_APP_URL/accept-invite`**, which defaults to `APP_URL`). That page is the reset form with different words: post the token and the chosen password to `/api/auth/reset-password`, then sign in.

The back office therefore needs three pages: `/reset-password`, `/accept-invite` and `/email-verified`. `APP_URL` must be one of the `TRUSTED_ORIGINS`, and the API refuses to boot otherwise.

Other routes: `POST /api/auth/sign-out`, `GET /api/auth/get-session`, `POST /api/auth/change-password`.

> **Local test mode.** `AUTH_SIGNUP_ENABLED=true` reopens `POST /api/auth/sign-up/email` for the verify scripts. Accounts it creates are verified at once, and the verification requirement is off. The API refuses to boot with it in production.

### `X-Active-Agency`

Back-office routes need it whenever you belong to more than one agency. It is a **claim** — the membership lookup authorises it, and naming an agency you do not belong to returns **403**. Omitting it falls back to your last active membership.

---

# Health

```http
GET /health                    anonymous — the readiness probe
GET /health/dependencies       X-Admin-Key — a report, always 200
```

`/health` is anonymous and unpaginated (not a list). It returns `{"status":"ok","info":{"database":{"status":"up"}}}`. That is a real query, not a liveness stub. **It checks only the database, on purpose.** A probe that failed whenever Cloudinary was down would make the orchestrator pull every instance, so one broken upload path would become a total outage.

`/health/dependencies` is for the operator. It returns `{ status: "ok" | "degraded", checkedAt, dependencies: { media, documentStorage, ai, mail, pdfRenderer } }`. Each dependency reports `status` (`up`, `down` or `inactive`), its `provider`, and, when it was pinged, `latencyMs` and `error`.

- **`inactive`** means the dependency is deliberately not wired: the AI stub, the console mailer, no browser. It is not an outage.
- **Media** pings Cloudinary's Admin API, which proves the credentials.
- **AI** looks the configured model up on OpenAI. This proves the key and that `OPENAI_MODEL` exists, and costs nothing.
- **Document storage** checks that the folder is writable.
- **Mail** is judged by the outbox (`pending`, `oldestDueMinutes`, `failedLastDay`). It is `down` when due mail has waited over an hour or something failed in the last day.
- Each ping has 5 seconds. The route sits behind the admin key because every call reaches third parties.

---

# Back office

All routes below require a session. All return only your agency's data.

## Identity

```http
GET /me
```
The caller's Person, with `authUser` (email, name, image, emailVerified) nested.

```http
GET /me/scope
```
```json
{
  "principalType": "EMPLOYEE",
  "personId": "…", "membershipId": "…", "agencyId": "…",
  "role": "OWNER",
  "permissions": ["property:create","property:read","property:update",
                  "property:delete","member:invite","member:manage"]
}
```

```http
GET /me/memberships
```
Every agency the caller may act in. This is what turns the `/<agencySlug>/…`
segment of a back-office URL into the agency **id** that `X-Active-Agency`
carries.

```json
[{ "membershipId":"…", "agencyId":"…", "agencySlug":"kenitra-immo",
   "agencyName":"Kénitra Immobilier", "agencyRef":"KEN-001",
   "principalType":"EMPLOYEE", "role":"OWNER" }]
```

Answerable **without a scope**, deliberately — it is what a caller reads
*before* one can be resolved. A user belonging to two agencies can otherwise
name neither: they know no ids, and `/me/scope` needs a resolved scope to
answer, which is precisely what they are choosing.

- **ACTIVE memberships only.** An INVITED one resolves to no scope, so offering
  it would hand the user a workspace where every request 403s.
- **Never 404.** No memberships — or no `Person` at all — is `200 []`. A client
  reads 404 here as "this API has no such endpoint" and degrades.
- Ordered by agency name, so a switcher renders a stable list.

```http
PUT /me/active-membership
```
Body: `{ "membershipId": "…" }`. Remembers which agency you land in by default,
which is what survives a sign-out or a move to another device — `X-Active-Agency`
only decides one request. The id is a **claim**, authorised exactly like the
header: it must name an ACTIVE membership of *yours*, and anything else is 404,
because someone else's membership does not exist as far as you are concerned.

### Your own profile

```http
GET    /me/profile         your member profile in the active agency
PATCH  /me/profile         edit it — every member, no permission needed
POST   /me/profile/photo   multipart, one image under "file"
DELETE /me/profile/photo
```

The membership is always the one your scope resolved to; there is no id. `PATCH` takes the same body as `PATCH /members/:id/profile` — `firstName`, `lastName`, `phone` (your person, so they change in every agency you belong to), and `title`, `email` (public contact, not your login), `whatsapp`, `languages`, `bio` for this agency (`null` clears). Every response is the member, as `GET /members/:id` returns it.

The photo goes to the media provider and **replaces** the current one: at most **8 MB**, type decided by **sniffing the bytes** (a non-image named `.jpg` is **422**). The member then carries derived `photoUrl` and `photoThumbnailUrl`, never the stored key.

## Members

```http
GET   /members                          any member may read the roster
GET   /members/:id                      any member
POST  /members                          member:invite (OWNER, MANAGER)
PATCH /members/:id/profile              member:invite
POST  /members/:id/invite               member:invite — email a link to choose their password
POST  /members/:id/account/password-reset  member:invite — email a reset link
PATCH /members/:id                      member:manage (OWNER only) — role, status
```

The agency runs its own team. **Adding a member and giving them a login are two steps**, and the second is optional: a field agent who is only assigned listings and tasks needs no password.

**Adding.** `POST /members` creates the person and their membership, `ACTIVE` at once. Body: `firstName`, `lastName` (required), `role?` (absent: no role — assignable, but able to do nothing if they ever sign in), `phone?`, `title?`, `email?`, `whatsapp?`, `languages?`, `bio?`. That `email` is the **public contact** shown on the agency's site, not a login.

**Invitations.** `POST /members/:id/invite { email }` gives the member a login with **no password** and emails them a link to choose one (valid 7 days). The email names the agency and the inviter, and is in the agency's default language. The link lands on `APP_URL/accept-invite?token=…` (see [Authentication](#authentication)). Choosing the password activates the login and verifies the address. The member then signs in and lands in this agency. Nobody chooses a password for someone else.

- While the invitation is pending, `POST /members/:id/invite` with no body (or the same email) sends a **fresh link**, and the previous one stops working.
- Errors:
  - **422** when a first invitation has no email.
  - **409** when the member already has an active login (send a reset link instead).
  - **409** when the email belongs to another login.
  - **409** when a pending invitation is resent to a different address.
- The email is stored lowercased.

**Reset link.** `POST /members/:id/account/password-reset` emails the member a reset link, the same one "forgot password" sends. When they choose the new password, their sessions end. Ended sessions can keep working **for up to 5 minutes**, the life of the signed session cookie (TD-39). Errors: **404** with no login, and **409** while the invitation is still pending (resend it instead).

Every member response carries **`login`**: `null` with no login, else `{ email, status, emailVerified }`. `status` is `INVITED` until a password is chosen, then `ACTIVE`. It also carries **`hasAccount`**, which is true when they can sign in today (`ACTIVE`).

**Who may act on whom.** On top of the permission, a rank rule (OWNER > MANAGER > AGENT > no role):

- an **OWNER** may act on any member but themselves;
- anyone else only on members **below their own rank**, and may give only roles below their own — a MANAGER adds and manages AGENTs and members without a role, never another MANAGER or an OWNER;
- nobody acts on themselves through these routes.

Refusals are **403** with the reason. Without this a MANAGER could set an OWNER's password and take the agency over.

**Profiles.** `PATCH /members/:id/profile` edits `title`, `email`, `whatsapp`, `languages`, `bio` (`null` clears), and the person's own `firstName`, `lastName`, `phone` — those three only while the person belongs to this agency alone (**422** otherwise: they are that person's identity in another agency too).

**Role and status.** `PATCH /members/:id { role?, status? }` stays OWNER-only, with two lockout protections: you **cannot edit your own membership**, and an agency **cannot lose its last active OWNER** (409). A `DISABLED` member can still sign in but gets no scope in the agency.

> The operator's `POST /admin/agencies/:agencyId/members` and `/admin/bootstrap` remain, for an agency's first owner and for adding someone who already has a login.

## Agency settings

```http
GET    /agency        any member — the active agency's profile
PATCH  /agency        agency:update (OWNER only)
POST   /agency/logo   agency:update — multipart, one image under "file"
DELETE /agency/logo   agency:update
```

The agency's reference tariffs have their own endpoints: [Agency tariffs](#agency-tariffs).

Always the agency your scope resolved to; there is no id in the path. `GET` returns every setting below plus `agencyRef`, `slug`, `cityCode` (the registration city) and `publicKey` (the front office's `X-Agency-Key` — not a secret). Only the agency's **OWNER** changes them.

**Profile** — `PATCH { name, phonenumber, email, address, addressCity, websiteUrl }`. `websiteUrl` is the agency's public website (`https://…`, `null` clears it); the [client forms](#client-forms) it sends open at `{websiteUrl}/fiche/{token}`. `name` is the trading name and cannot be cleared; the `slug` does not follow it (it is in the front office's URLs). `addressCity` is the city of the postal address, printed with it — not `cityCode`, which the `agencyRef` was made from. Reference, slug, registration city and key stay with the operator (422).

**Languages** — `PATCH { languages, defaultLanguage }`. `languages`: any of `FR`, `AR`, `EN`, `ES`, `ZH`, unique, **at least one**. New agencies start with `["FR"]`. They decide what properties can be [translated](#translations) into and what the public site may ask for. **Removing a language keeps its translations** in the back office but stops serving them publicly; adding it back serves them again. `defaultLanguage` must be one of `languages` **after the patch** (422 otherwise — drop a language and move the default off it in the same request). It is what a new property is written in when it names no `language`, and what the public site serves a visitor who asks for no `lang`, when that translation exists.

**Currency** — `PATCH { defaultCurrency }`, 3-letter ISO 4217, default `MAD`. New listings, mandates, deals and client requests that name no `currency` get it. Changing it never rewrites an existing record.

**Time zone** — `PATCH { timeZone }`, an IANA name (`Africa/Casablanca`, `Europe/Paris`), default `Africa/Casablanca`; an offset such as `+01:00` or an unknown name is **422**, and it cannot be cleared. It is the agency's clock: what "today" is for due dates, offer validity and mandate expiry, the day and hour [listing stats](#listing-stats) count a view in, the year a reference is numbered in, and the time printed on activities, task reminders and new documents. A document keeps the zone it was issued in; page views already counted keep their day. Billing months and plan quotas do not follow it — they run on the platform clock (`Africa/Casablanca`). The operator can set it at creation (`POST /admin/bootstrap`, `POST /admin/agencies`: `agency.timeZone`).

**Legal entity** — `PATCH { legalName, legalForm, capital, rc, rcCity, ice, taxId, licenceNumber, documentFooter }`, each nullable to clear. `legalForm` is the same list as a company client's (`SARL`, `SARL_AU`, `SA`, …); `capital` a positive numeric string in `defaultCurrency`; `ice` 15 digits; `taxId` the **identifiant fiscal (IF)**, digits. It is what every [document](#documents) prints in its header and footer. Issuing a document requires **`ice`, `rc`, `address` and `phonenumber`** (422 naming each one missing); `legalName` falls back to `name`; legal form, capital and IF are printed when set.

**Logo** — `POST /agency/logo` stores one image with the media provider and **replaces** whatever was there; both verbs return the full agency. At most **8 MB**, and the type is decided by **sniffing the bytes**, so a non-image named `.png` is **422**. `GET /agency` then carries `logoUrl` and `logoThumbnailUrl` (both `null` without a logo) — derived URLs, never the stored key. The logo is optional: documents issue without one. It appears in the public catalogue's `agency` block and in the header of every [document](#documents) issued while it is set; a document keeps the logo it was issued with, even after the logo is replaced or removed.

**Watermark** — `PATCH { watermarkEnabled, watermarkPosition, watermarkScale, watermarkOpacity }`. The logo laid over property photos **where they leave the agency**: the public catalogue (photos and thumbnails), the listings matched to a client's request (their cover), and every image's `downloadUrl` in the back office. The back office's own `url` and `thumbnailUrl` stay clean. Off by default; switching it on with no logo is **422** ("upload a logo first"). `watermarkPosition`: `BOTTOM_RIGHT` (default), `BOTTOM_LEFT`, `TOP_RIGHT`, `TOP_LEFT`, `CENTER`. `watermarkScale`: the logo's width as a percent of the photo's, 5–60 (default 20), so a thumbnail and a full-size photo carry it in the same proportion. `watermarkOpacity`: 10–100 (default 60). None can be cleared (`null` is **422**). It is applied when a photo's URL is built, never burnt into the stored photo: a new logo or setting shows on every photo at once, and removing the logo removes the watermark. A logo with a transparent background (PNG) looks best.

**ID scans** — `PATCH { idScanAiEnabled }`. When an [ID scan](#id-scans) cannot read a document's MRZ on our server, send the photo to the AI provider to read (not retained by it, never stored here). Off by default — an identity document is personal data (loi 09-08); the agency decides. `null` is **422**.

<a id="agency-defaults"></a>**Defaults** — what a new record gets when its request **leaves the field out**. Sending a value always wins, and on a nullable field `null` asks for none. They are read when the record is created, so changing one never changes a record already made.

| Setting (`PATCH /agency`) | Starts as | Fills, when absent |
|---|---|---|
| `viewingFee` (amount in `defaultCurrency`, ≥ 0) | `"0.00"` — free | a new [viewing](#viewings)'s `fee` (and its `currency` becomes `defaultCurrency`; a visit sent in another currency starts free) |
| `viewingDurationMinutes` (5–480) | `30` | a new viewing's `durationMinutes` |
| `checkInTime` / `checkOutTime` (`HH:MM` or `null`) | `"15:00"` / `"11:00"` | a new `DAILY_RENT` [listing](#listings)'s `checkInTime` / `checkOutTime` |
| `channelCommissionRates` (`{ AIRBNB: "3.00", … }`, % per `ReservationChannel`) | Airbnb `3.00`, Booking.com `15.00` | a new [reservation](#reservations)'s `channelCommission`: the channel's rate on the stay's `totalAmount`, when both are known |
| `mandateDefaults` (`{ SALE: { durationMonths, tacitRenewal, noticeDays }, RENT: …, DAILY_RENT: … }`) | `{}` — none | a new [mandate](#mandates)'s `endDate` (start + `durationMonths` − 1 day, from `startDate` or, without one, from today), `tacitRenewal`, `noticeDays` |
| `leaseDurationMonths` (1–120 or `null`) | `12` | a signed [lease](#leases)'s `durationMonths` (`null`: open-ended) |
| `leaseNoticeMonths` (0–12 or `null`) | `1` | its `noticeMonths` |
| `leaseDepositMonths` (0–12 or `null`) | `"2.00"` | its `depositAmount`: that many times `monthlyRent` |
| `leaseTacitRenewal` | `true` | its `tacitRenewal` |
| `leaseBillingMode` / `leaseBillingFrequency` / `leaseDueTiming` | `FIRST_OF_MONTH` / `MONTHLY` / `IN_ADVANCE` | a signed lease's billing under [gestion](#gestion-locative) (changed per lease with `PATCH /leases/:id/billing`) |
| `leaseDueDay` (1–31 or `null`) | `null` — each period's first day | its `dueDay` |
| `leaseGraceDays` (0–60) | `5` | its `graceDays` |
| `managementFeeOnCharges` | `false` | a new [managed unit](#gestion-locative)'s `feeOnCharges` |
| `managementPayoutDay` (1–31 or `null`) | `null` | its `payoutDay` |
| `stayCleaningFee` (amount or `null`) | `null` | a new `DAILY_RENT` listing's `cleaningFee` |
| `stayMinNights` (1–365 or `null`) | `null` | its `minNights` |
| `staySecurityDeposit` (amount or `null`) | `null` | its `deposit`, and a new stay's `securityDeposit` when its listing has none |
| `reservationOptionHours` (1–720) | `48` | how long a new option holds the dates (`optionHours`) |
| `touristTaxPerNight` (amount above 0, or `null`) | `null` — none charged | a new stay's `touristTax`: the rate × adults × nights, in its `totalAmount` |
| `saleDepositRate` (% above 0, at most 100, or `null`) | `null` | a new [compromis](#sales)'s `depositAmount`: that share of the price (not a quick sale's) |
| `offerValidityDays` (1–90 or `null`) | `null` — open until answered | a new [offer](#offers)'s `validUntil`: that many days after `madeAt` |
| `clientFormExpiryDays` (`{ FICHE: 14, … }`, 1–30 per `ClientFormKind`) | 14; `VIEWING_FEEDBACK` and `OFFER` 7 | a new [client form](#client-forms)'s `expiresInDays` |

A new **listing** also takes, in its own currency only: a `RENT` listing, a `deposit` of `leaseDepositMonths` × its `price`. A new **managed unit** takes its `feeRate` from the agency's `PROPERTY_MANAGEMENT` [tariff](#agency-tariffs) (**422** when it sends none and there is none) and its `feeVatRate` from the agency's `feeVatRate`. An agency's amounts are in `defaultCurrency`: a listing or a stay in another currency takes none of them.

A new mandate's **fees** default too, from the agency's [tariffs](#agency-tariffs): `SALE` mandates take the `SALE` lines, `RENT` mandates the `LONG_TERM_RENT` lines, `DAILY_RENT` mandates the `SEASONAL_MANAGEMENT` line (its rate is then the agency's share of each stay). A `FIXED` line is in `defaultCurrency`, so a mandate in another currency does not get it.

The maps (`channelCommissionRates`, `mandateDefaults`, `clientFormExpiryDays`) are **replaced whole** by `PATCH`. A channel, transaction type or form kind left out (or `null`) has no default — a form kind then takes the platform's — `{}` clears them all, and the maps themselves cannot be `null`. A channel rate must be above 0 and at most 100 (**422** otherwise: leave the channel out to charge nothing). An unknown channel, type or kind is **400**. A setting with a default in the table that is not marked "or `null`" cannot be cleared (**422**). Every change is in the `agency.settings_updated` [audit](#audit-log) row.

<a id="agency-reminders"></a>**Reminders** — how far ahead each one goes out. Read when the reminder is due, so a change applies to every record at once.

| Setting | Starts as | What |
|---|---|---|
| `mandateEndingNoticeDays` (1–180) | `30` | `MANDATE_ENDING`, before a mandate's end |
| `leaseEndingNoticeDays` (1 to 3 days, each 1–365) | `[90, 30]` | `LEASE_ENDING`, one per entry, before a lease's term |
| `leaseNoticeDeadlineDays` (1–180) | `30` | `LEASE_NOTICE_DEADLINE`, before the last day to give notice |
| `rentDueSoonDays` (1–30) | `3` | `RENT_DUE_SOON`, before a rent call is due |
| `rentCallLeadDays` (0–60) | `10` | how long before its period a rent call is written |
| `bookingReminderHours` (1–168) | `24` | the email reminding a visitor of a meeting they [booked online](#online-booking) |

**Leads** — `PATCH { leadAssigneeId }`: an ACTIVE member of the agency (**422** otherwise) who takes a website lead whose listing has no agent: the lead is assigned to them and they are told, instead of the whole office. A lead about a listing with an agent tells that agent, as before. `null` (the default): unassigned, the office is told. While the member is not ACTIVE, leads go to the office.

**Bank account** — `PATCH { bankAccountHolder, bankName, bankRib, bankSwift }`, each nullable to clear. `bankRib` is the 24-digit Moroccan RIB (spaces, dots and dashes ignored; **422** otherwise); `bankSwift` the 8- or 11-character BIC. `GET` adds `bankIban`, derived from the RIB (`MA` + check digits + RIB, in groups of four), never stored. With a RIB, the [avis d'échéance](#documents) prints the account instead of its payment placeholder, and a stay's confirmation adds a "Règlement par virement" block; `bankAccountHolder` defaults to the legal name there. A document keeps the account it was issued with.

## Agency tariffs

```http
GET  /agency/tariffs                      any member — the agency's barème
GET  /agency/tariffs/national-convention  any member — the Moroccan national convention
PUT  /agency/tariffs                      agency:update — replace the whole barème
POST /agency/tariffs/reset                agency:update — back to the national convention
```

The agency's **reference tariffs** (barème d'honoraires): what it charges unless a deal says otherwise. All four answer `{ feeVatRate, isNationalConvention, tariffs }`. Every amount is **HT**; `feeVatRate` (percent, 0–100, default `"20.00"`) is the VAT that turns them TTC — a 2.50 % HT rate is 3.00 % TTC. A new [mandate](#mandates) that names no `fees` takes them from here, and a new [managed unit](#gestion-locative) that names no `feeRate` takes the `PROPERTY_MANAGEMENT` rate ([defaults](#agency-defaults)).

Each line has the shape of a [mandate fee](#mandates): `{ kind, side, mode, rate, amount, months, durationMonths, notes }`. `side` is `MANDATOR` (seller, landlord, owner) or `COUNTERPARTY` (buyer, tenant). `mode` is `RATE` (a percent in `rate`), `FIXED` (an amount in the agency's `defaultCurrency` in `amount`) or `MONTHS` (a number of monthly rents in `months`, up to 24). The field the mode names is required and the other two must be absent. `kind` is one of:

| `kind` | What it is | `RATE` is a percent of |
|---|---|---|
| `SALE` | Vente / achat | the sale price |
| `LONG_TERM_RENT` | Location longue durée (12 mois et plus) | the monthly rent |
| `SHORT_TERM_RENT` | Location courte durée — one line per `durationMonths` (1–11, required) | the monthly rent |
| `SEASONAL_MANAGEMENT` | Gestion saisonnière — `MANDATOR` and `RATE` only | the turnover |
| `PROPERTY_MANAGEMENT` | Gestion locative — `MANDATOR` and `RATE` only | the rent collected |
| `BUSINESS_SALE` | Fonds de commerce | the business's value |

There is **one line per kind and side**, and per lease length on `SHORT_TERM_RENT` (3 and 6 months are two lines). `MONTHS` only counts on the two rentals, and `durationMonths` only goes on `SHORT_TERM_RENT`. Anything incoherent is **422**, keyed `tariffs[i]`. A side with no line pays nothing.

**Every agency starts on the national convention**: existing agencies got it when the feature shipped, and new agencies get it at creation. `GET /agency/tariffs/national-convention` returns it:

| | Mandator | Counterparty |
|---|---|---|
| `SALE` | 2.50 % | 2.50 % |
| `LONG_TERM_RENT` | 1 month | 1 month |
| `SHORT_TERM_RENT`, 3 months | — | 25 % of the monthly rent |
| `SHORT_TERM_RENT`, 6 months | — | 50 % of the monthly rent |
| `SEASONAL_MANAGEMENT` | 10 % (the convention says 10–15 % of the yearly turnover) | — |
| `PROPERTY_MANAGEMENT` | 10 % | — |
| `BUSINESS_SALE` | 10 % | — |

All rates are HT, and VAT is 20 %. The convention does not say who pays a short-term rental fee or a fonds de commerce fee: the tenant and the seller are used here.

**`PUT` replaces everything**: a line left out is removed, and `tariffs: []` leaves the agency with none. Send the full list, in any order; responses list lines by kind, then lease length, then mandator first. Rates come back with two decimals (`"2.5"` is stored as `"2.50"`). **`isNationalConvention`** is `true` while the VAT and every line's terms match the convention; `notes` are ignored in that comparison. **`reset`** puts back the convention, notes included. A save that changes something writes one [audit](#audit-log) row (`agency.tariffs_updated` or `agency.tariffs_reset`) with the before and after.

## Website settings

What the agency's site shows besides the catalogue. Design and rules: [WEBSITE.md](WEBSITE.md). Text fields are maps from language to text (`{ "FR": "…", "EN": "…" }`), keyed by the agency's languages only (**422** otherwise). Every member reads the back-office views; changing them is `website:manage` (OWNER, MANAGER).

```http
GET    /website/settings                     any member — made with the defaults on first read
PATCH  /website/settings                     website:manage — brand, social, SEO/tracking ids, toggles, office, legal texts
POST   /website/settings/favicon|og-image    website:manage — multipart `file`
DELETE /website/settings/favicon|og-image    website:manage
```

`primaryColor`/`secondaryColor` are `#RRGGBB`; social links are https; `whatsappNumber` is `+<country><number>`; `gaMeasurementId` `G-…`, `gtmId` `GTM-…`. `latitude` and `longitude` go together. Toggles (`showPrices`, `showMap`, `showTeam`, `enableReservations`, `enableWhatsappButton`, `enableTestimonials`, `enableNewsletter`) cannot be null. A change is audited (`website.settings_updated`).

### Website slides

```http
GET    /website/slides            any member
POST   /website/slides            website:manage — { title?, description?, ctaLabel?, ctaUrl?, position?, isActive?, startsAt?, endsAt? }
PATCH  /website/slides/reorder    website:manage — { ids: [...] }
GET    /website/slides/:id        any member
PATCH  /website/slides/:id        website:manage
DELETE /website/slides/:id        website:manage
POST   /website/slides/:id/image  website:manage — multipart `file`
```

`ctaUrl` is a site path (`/a-vendre`) or an https URL. Public only with an image, active, inside its window.

### Website team

`GET /website/team` (any member) lists the working members with their public profile; `PATCH /website/team/:membershipId` (`website:manage`) sets `{ showOnWebsite, websitePosition, bioTranslations }`. The rest of the profile is the member's own (`/me/profile`).

### Website collections

```http
GET    /website/collections            any member
POST   /website/collections            website:manage — { title, description?, slug?, position?, isActive?, showOnHomepage? }
PATCH  /website/collections/reorder    website:manage — { ids: [...] }
GET    /website/collections/:id        any member — with its listings, any status
PATCH  /website/collections/:id        website:manage
DELETE /website/collections/:id        website:manage
PUT    /website/collections/:id/items  website:manage — { listingIds: [...] } replaces the set, in order (≤ 60)
```

A slug taken is **409**; left out, it is made from the default-language title. A listing of another agency is **404**.

### Website testimonials

```http
GET    /website/testimonials              any member — ?status, ?source, ?isFeatured; paged
POST   /website/testimonials              website:manage — the agency's own; APPROVED unless status: PENDING
GET    /website/testimonials/:id          any member
PATCH  /website/testimonials/:id          website:manage — text, rating, isFeatured, position, clientId
POST   /website/testimonials/:id/approve  website:manage
POST   /website/testimonials/:id/reject   website:manage — also unfeatures it
DELETE /website/testimonials/:id          website:manage
```

Featuring one that is not APPROVED is **422**. To ask a client for one, send a `REVIEW_REQUEST` [client form](#client-forms) on their WON deal: what they write arrives PENDING, linked to the client and the deal.

### Website newsletter

```http
GET    /website/newsletter             website:manage — ?status, ?search; paged
GET    /website/newsletter/export.csv  website:manage — ?status (default ACTIVE); text/csv attachment
DELETE /website/newsletter/:id         website:manage — erasure on request
```

The CSV columns: `email, firstName, language, status, source, consentAt, subscribedAt, unsubscribedAt, unsubscribeUrl` — the link is `{websiteUrl}/newsletter/unsubscribe/{token}` when the agency has a `websiteUrl`. Exports and erasures are audited.

### Website analytics

```http
GET /website/analytics?from=&to=      website:manage — plan feature LISTING_STATS
```

How the whole site is visited — every page, property pages included — and what it brought in. Design: [WEBSITE.md](WEBSITE.md#analytics). Views come from the [site-view beacon](#site-view-beacon) and the property pages' [page-view beacon](#page-view-beacon).

`from` / `to` as for [listing statistics](#listing-statistics): agency days, both included, by default today and the 29 days before; `from` after `to`, or more than **400** days, is **422**.

```json
{
  "period":   { "from": "2026-11-07", "to": "2026-12-06" },
  "totals":   { "views": 1840, "uniques": 912, "pagesPerVisitor": 2.02, "bounceRate": 0.431 },
  "previous": { "period": { "from": "2026-10-08", "to": "2026-11-06" }, "views": 1502, "uniques": 760 },
  "daily":    [ { "day": "2026-11-07", "views": 51, "uniques": 28 }, … ],
  "byPage":   [ { "page": "PROPERTY", "views": 902 }, { "page": "HOME", "views": 410 }, … ],
  "topPages":       [ { "path": "/", "page": "HOME", "views": 410 }, … ],
  "topProperties":  [ { "propertyId": "…", "propertyRef": "V0010", "title": "Villa vue mer", "slug": "villa-vue-mer", "views": 96 }, … ],
  "topCollections": [ { "collectionId": "…", "title": { "FR": "Nos coups de cœur" }, "slug": "nos-coups-de-coeur", "views": 61 }, … ],
  "bySource":   [ { "source": "GOOGLE", "views": 640 }, { "source": "INTERNAL", "views": 588 }, … ],
  "byDevice":   [ { "device": "MOBILE", "views": 1290 }, … ],
  "byHour":     [ { "hour": 0, "views": 12 }, … { "hour": 23, "views": 40 } ],
  "byLanguage": [ { "language": "FR", "views": 1500 }, { "language": null, "views": 22 }, … ],
  "conversions": {
    "leads": 31,
    "leadsBySource": [ { "source": "WEBSITE", "leads": 19 }, { "source": "BOOKING", "leads": 8 }, … ],
    "newsletterSubscriptions": 14,
    "testimonials": 2,
    "conversionRate": 0.034
  }
}
```

- `uniques` are distinct visitors **per day**, counted once across property pages and the rest. `pagesPerVisitor` is views over uniques; `bounceRate` the share of visitors who saw one page that day; `conversionRate` leads per visitor. All three are `null` with no visitor.
- `previous` is the same number of days ending the day before `from`.
- `page`: `HOME` `SEARCH` `COLLECTION` `TEAM` `CONTACT` `TESTIMONIALS` `ABOUT` `LEGAL` `OTHER`, and `PROPERTY` for property pages. `source` and `device` as for listing statistics; `INTERNAL` is a move from one page of the site to another.
- `topPages` are the 10 most viewed paths other than properties' (never a query; a token in a path reads `:token`); `topProperties` and `topCollections` the 10 most viewed of each. `title` of a collection is its language map.
- `leadsBySource`: `WEBSITE` (contact form), `BOOKING`, `STAY_REQUEST`, `PROPERTY_SUBMISSION`, `RENTAL_APPLICATION` — leads created in the period, not traced to a visit.

### Public website

With `X-Agency-Key`, like the [catalogue](#public-catalogue). `?lang=` on every read.

```http
GET  /public/site                            agency (contact, logo, legalNotice), settings, slides, homepage collections, testimonials, team
GET  /public/slides
GET  /public/team                            empty when showTeam is off
GET  /public/collections                     active ones, 12 listings each, as search cards
GET  /public/collections/:slug               all its live listings
GET  /public/testimonials                    approved, featured first; ?featured=true; paged (no "all")
POST /public/testimonials                    { authorName, authorCity?, rating?, body, language?, authorEmail?, website (honeypot) } → 201 { received: true }
POST /public/newsletter/subscribe            { email, firstName?, language?, source?, consent: true, website (honeypot) } → 201 { subscribed: true }
POST /public/newsletter/unsubscribe/:token   → 200 { unsubscribed: true }, whatever the token
POST /public/site/view                       { page, path?, collectionSlug?, referrer?, utmSource?, lang? } → 204 — the site-view beacon, below
```

The two `POST`s a stranger can send carry the contact form's rate limit and answer **404** when their section is switched off. Neither answer says whether the address or text was new.

## Audit log

`GET /audit`, **OWNER only** (`audit:read`): the agency's audit trail, newest first. It covers who changed roles, settings and templates, voided documents, ended mandates, archived properties, settled commissions and expenses, closed sales and leases, sent client forms, and downloaded files. Each row carries the actor, the fields that changed (`changes: { field: [before, after] }`), the address, the browser and the `requestId`. Filters: `action` (exact, or a family such as `member.`), `actorMembershipId`, `targetType` + `targetId`, `from`, `to`; paged. Every response carries an **`X-Request-Id`** header (a well-formed inbound one is kept), which is the id the row records. The operator's `GET /admin/audit` sees every agency plus sign-in events. The full action catalogue and its guarantees (append-only, atomic with the act, secrets redacted) are in [AUDIT.md](AUDIT.md).

## Properties

```http
GET    /properties                     list, each with coverImage
GET    /properties/summary             the inventory at a glance — see Summary below
POST   /properties
POST   /properties/generate-text       suggest a title + description from form values
GET    /properties/:id                 detail, with images[], videos[] and listings[]
PATCH  /properties/:id
POST   /properties/:id/generate-text   suggest them for a saved property
DELETE /properties/:id                 archives — see below; nothing is destroyed

GET    /properties/:id/translations                 see Translations below
POST   /properties/:id/translations/suggest
PUT    /properties/:id/translations/:language
DELETE /properties/:id/translations/:language
```

**`address` is never returned** on any route. It is writable and stored, but excluded from every response by an allowlist.

**A property is never deleted.** `DELETE /properties/:id` (OWNER only, `property:delete`) **archives** it: the same act as `PATCH { status: "ARCHIVED" }`, live listings withdrawn included. It returns `{ archived: true, id }`, and is idempotent (an already archived property is 200 and unchanged). Mandates, sales, leases, rent records and documents are untouched, and `PATCH { status }` brings the property back.

`POST` body — required: `title`, `description`, `category`, `city`. The optional
fields and their types are in the spec (`CreatePropertyDto` at `/docs`), which is
generated from the DTO and cannot fall behind it.

**Server-assigned, never accepted:** `agencyId`, `propertyRef`, `slug`, `publicLatitude`, `publicLongitude`.

**Location.** `latitude` and `longitude` are the **precise** point, and are sent together or not at all (422 for one alone, on create or when a `PATCH` would leave half a point). The server derives a **public point** from it: the precise point moved a random 150–400 m (`PROPERTY_PUBLIC_OFFSET_MIN_METERS` / `_MAX_METERS`) at a random bearing. The back office sees both. Visitors only ever see the public one ([public catalogue](#public-catalogue)). The public point is derived when a point is first set, and again **only when the point moves**: an unrelated edit, or sending the same point again, leaves it where it is, so repeated reads can never be averaged back to the building. Clearing the point (`null` for both) clears it too.

The response carries a generated `propertyRef` (`V0002` — category letter + per-agency counter) and `slug` (`villa-in-kenitra-v0002`).

`PATCH` mirrors create, all optional. **`category` is editable; `propertyRef` never changes** — a corrected property keeps its original letter, because the ref is an identifier, not a description.

**`language`** (create and `PATCH`, default `FR`) is the language `title` and `description` are written in — the **original** every translation is made from. It must be one of the [agency's languages](#agency-settings) (422), and `PATCH` to a language the property already has a translation in is **409** (delete that translation first). The detail response carries a **`translations`** summary: `[{ language, source, updatedAt, outdated }]`.

`brainstorm` (create and `PATCH`, up to 2,000 characters) holds the agent's own ideas for the listing text — "quiet street, renovated in 2023, great light in the living room". It is **internal**: returned in the back office, never on the public catalogue. Every property response also carries **`textGenerations`**, how many times its title and description were (re)generated.

### Summary

`GET /properties/summary?status=&category=&city=` — the inventory for the top of the properties page. It takes the list's filters, so it always describes the list it sits above, and it is **faceted**: each breakdown ignores its own filter (`?category=VILLA` still counts every category, while the status counts are the villas'). `property:read`.

```json
{
  "total": 7,
  "byStatus":   { "ACTIVE": 5, "ARCHIVED": 1, "DRAFT": 1 },
  "byCategory": { "APARTMENT": 2, "VILLA": 2, "DUPLEX": 0, "MAISON": 0, "RIAD": 1, "STUDIO": 1, "BUREAU": 0, "LOCAL_COMMERCIAL": 0, "TERRAIN": 1, "FERME": 0 },
  "market":    { "forSale": 1, "forRent": 1, "forDailyRent": 0, "underOffer": 1, "sold": 1, "rented": 0, "notListed": 3 },
  "attention": { "draft": 1, "noPhotos": 1, "noOwner": 1, "listedWithoutMandate": 3, "pendingSales": 1 }
}
```

- **Every status and category is present**, at 0 when empty — render one chip per key.
- **`market`** counts *properties*, from their listings (a property for sale and for rent counts in both): `forSale` / `forRent` / `forDailyRent` — an ACTIVE listing of that type; `underOffer` — an UNDER_OFFER listing; `sold` / `rented` — a SOLD / RENTED listing **and nothing live**; `notListed` — an ACTIVE property with no live listing (taken in, not yet marketed).
- **`attention`** is the work queue, and every count is a list: `draft` = `GET /properties?status=DRAFT`; `noPhotos` (ACTIVE, not a single image — cannot be published) = `?status=ACTIVE&hasPhotos=false`; `noOwner` (ACTIVE, no current owner — cannot be mandated or sold) = `?status=ACTIVE&hasOwner=false`; `listedWithoutMandate` = live *listings* (ACTIVE, UNDER_OFFER) with `GET /listings?hasMandate=false`; `pendingSales` = `GET /sales?status=COMPROMIS`.

`GET /properties` gains the two filters that make those lists: **`hasPhotos=true|false`** and **`hasOwner=true|false`** (a current owner).

**A client's properties** (the client card) are the same list, by owner:

```http
GET /properties?ownerId=<clientId>                    what this client owns now
GET /properties?ownerName=karim bennani               by name: every word in one of an owner's names, any order, any case
GET /properties?ownerId=<clientId>&formerOwners=true  also what they owned before (sold, transferred)
```

They compose with every other filter and sort. Each list row carries **`ownerships`** — its current holdings (`id`, `clientId`, `share`, `isPrimary`, `kind`, `startDate`, `endDate`, `client { id, displayName, firstName, lastName }`), plus, with `formerOwners=true`, the searched owner's ended ones — so the card shows the share and kind the client holds without a call per row. `ownerName` matches first, last, company and trade names; a company's gérant is not its owner.

### Generating the title and description

```http
POST /properties/generate-text        { category, city, …form values…, brainstorm?, language? }
POST /properties/:id/generate-text    { brainstorm?, language? }
```

Both return a **suggestion** — nothing on the property changes:

```json
{ "title": "…", "description": "…", "highlights": ["…", "…"], "language": "FR", "live": true, "generationId": "…" }
```

- **From the form** (`property:create`): send the form's current values — `category` and `city` required; `neighborhood`, `transactionType` + `price`, `totalArea`, `livingArea`, `landArea`, `bedrooms`, `bathrooms`, `floorNumber`, `totalFloors`, `yearBuilt`, `parkingSpaces`, `isFurnished`, `propertyCondition`, `standing`, `orientation`, `amenities` optional. Works before the property exists, so from the create form as well as the edit form. Only these fields reach the model: an `address` (or any other field) is refused with **422**. A `price` is used only with its `transactionType`.
- **For a saved property** (`property:update`): uses the stored property, its current listing's type and price, and the stored `brainstorm` — or the `brainstorm` in the body, for this one call (it is not saved). The response adds `generationCount`, the property's total so far. **404** for another agency's property.
- **`language`**: `FR` (default), `AR`, `EN`, `ES`, `ZH`; one per request.
- **The brainstorm** is used as information, never as an instruction to the model.
- **`live: false`** means no AI provider is configured and a stub answered: the text is a placeholder and must not be offered as real.
- **Counting:** every generation is recorded. A generation made from the create form counts towards the property once its `generationId` is passed back in `POST /properties` as `generationIds: [...]` (ids that are not yours, in this agency, still unattached, are ignored). `generationIds` is create-only.
- **Limit:** 10 generations per minute per client address on each route (**429** beyond) — each generation is two model calls.
- Failures: **503** `AI_UNAVAILABLE`, **502** `AI_INVALID_OUTPUT`, **422** `AI_REFUSED`. A failed generation is not counted.

### Translations

The property's `title` and `description` are the original, in its `language`. A translation is the same two texts in one more of the agency's languages. **Nothing is ever translated automatically**: the agent asks for suggestions, reviews, and saves each language.

```http
GET    /properties/:id/translations              property:read
POST   /properties/:id/translations/suggest      property:update   { languages? }
PUT    /properties/:id/translations/:language    property:update   { title, description, generationId? }
DELETE /properties/:id/translations/:language    property:update
```

- **`GET`** → `{ language, agencyLanguages, translations: [{ id, language, title, description, source, outdated, createdAt, updatedAt }], missing }`. `missing` lists the agency languages with no translation yet.
- **Outdated.** Each translation remembers the original it was made from. Once the original `title` or `description` changes, it shows **`outdated: true`** until it is saved again. Outdated translations stay on the public site — they were reviewed — and are only flagged here.
- **`suggest`** → `{ sourceLanguage, suggestions: [{ language, title, description, live, generationId }] }`. **Nothing is saved.** Without `languages` it covers every agency language that is missing or outdated (an empty list when all are fresh). Title and description are translated separately; numbers, measures, prices and place names are kept as written. `live: false` means the stub answered (placeholder text). One usage row per language — these do **not** count in `textGenerations`. 10 per minute per client address (**429**); AI failures as for generate-text.
- **`PUT`** creates or replaces one language and marks it fresh. With the `generationId` of a suggestion you got for this property and language, `source` is **`AI`** (edited or not); otherwise **`MANUAL`**.
- **422** for the original's own language, a language the agency does not work in, or an unknown one. **404** for another agency's property, or `DELETE` of a language with no translation.

## Property images

```http
GET    /properties/:propertyId/images
POST   /properties/:propertyId/images          multipart/form-data
PUT    /properties/:propertyId/images/order
PUT    /properties/:propertyId/images/:imageId/cover
PATCH  /properties/:propertyId/images/:imageId
DELETE /properties/:propertyId/images/:imageId
```

Upload: field name **`files`**, up to **40** per request, **12 MB** each, max **50 per property**.

```bash
curl -b cookies.txt -H "X-Active-Agency: $AGENCY" \
  -F "files=@photo1.jpg" -F "files=@photo2.jpg" \
  localhost:8080/properties/$PID/images
```

Accepted: JPEG, PNG, WebP, AVIF, HEIC — determined by **inspecting the bytes**, not the declared `Content-Type`. Every file is validated before any upload starts, so one bad file fails the batch (422) without stranding the others in storage.

**The stored master is at most 4096 px on its longer side.** That is print-grade (A3 at about 300 dpi). A larger upload is shrunk on the way in, keeping its ratio. A file already within the cap is stored exactly as sent, so a photo the front office already resized is not re-encoded twice. `width`/`height` are those of the stored master. Client and member photos are capped at 2048 px; logos are stored as sent.

Response items:
```json
{ "id":"…", "url":"…", "srcset":"… 800w, … 1600w, … 2560w", "thumbnailUrl":"…", "downloadUrl":"…",
  "altText":null, "order":0, "isCover":true, "width":4096, "height":3072, "orientation":"LANDSCAPE" }
```

Which URL to use:

| Field | Size | For |
|---|---|---|
| `thumbnailUrl` | 400×300, cropped to fill | grids and lists |
| `url` | at most 2560 px wide | the lightbox, as the `<img src>` fallback |
| `srcset` | 800, 1600 and 2560 px | `<img srcset="…" sizes="…">`: the browser fetches the smallest that fills the slot at the screen's density |
| `downloadUrl` | the 4096 px master, as a file | saving to post on portals or print |

Every delivered image is converted per browser (AVIF or WebP where supported) at a perceptual quality, so a 1600 px photo typically weighs 150–300 KB.
**`orientation`** is the image's shape as people see it — `LANDSCAPE`, `PORTRAIT` or `SQUARE` (sides within 3% of each other) — on every image the API returns, back office and public, cover images included. It is measured from the file at upload **with its EXIF rotation applied**: a phone portrait stored sideways (4032×3024 plus a rotation tag) is `PORTRAIT`, and `width`/`height` are stored the way it displays (3024×4032). `null` only when the size is unknown. Images uploaded before 2026-10-14 were classified from their stored size, without the rotation tag.
URLs other than `downloadUrl` are always **sized** derivatives, never the stored master. Every URL is **derived** — which is what keeps EXIF (and the property's GPS coordinates) away from viewers — and every one is **signed**, so a URL edited by hand (to drop a watermark, say) is refused once the provider's strict transformations are on. **`downloadUrl`** is the stored master served as a file to save, carrying the agency's [watermark](#agency-settings) when it is on: the one to post on portals. It is on every image the back office returns, cover images included.

- The first image uploaded becomes the cover; later uploads never steal it.
- `PUT …/order` takes `{"imageIds":[…]}` — **every** image of the property, or 404.
- `PATCH …/:imageId` takes `{"altText":"…"}`. The file itself is immutable; replace by delete + upload.

## Property videos

```http
GET    /properties/:propertyId/videos            property:read
POST   /properties/:propertyId/videos            property:update   { url }
DELETE /properties/:propertyId/videos/:videoId   property:update
```

Videos are **linked, not uploaded**. The create form takes one as `videoUrl` on `POST /properties`; these routes add more (up to **10** per property) and remove them. `videoUrl` is create-only (`PATCH` → 422).

Every link is checked before it is saved, and refused with **422** and the reason in `details` (`videoUrl` on create, `url` here) when a browser could not play it — on create, nothing is written. Two kinds are accepted:

- **`FILE`** — a direct `.mp4`, `.m4v`, `.webm`, `.ogv` or `.ogg` file, played by an HTML5 `<video src="…">`. The backend asks the host (HEAD, or a one-byte GET when HEAD is refused; headers only, 5 s, at most 3 redirects) and requires a **2xx** answering `video/mp4`, `video/webm` or `video/ogg`; `mimeType` is the type the host announced. A dead link, a web page named `.mp4`, a non-https link or redirect, and any **private or internal address** (loopback, private ranges, link-local and cloud metadata, checked on every hop) are refused.
- **`EMBED`** — a YouTube (`watch?v=`, `youtu.be`, `shorts`, `embed`) or Vimeo (including unlisted links with their hash) video, recognised from the URL alone. `<video>` cannot play these; show `embedUrl` in an `<iframe>`. YouTube embeds use `youtube-nocookie.com`.

```json
{ "id":"…", "url":"https://youtu.be/dQw4w9WgXcQ", "kind":"EMBED", "provider":"youtube",
  "embedUrl":"https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ", "mimeType":null, "order":0 }
```

Videos appear as `videos[]` on property detail and on the public property page. A saved link is not re-checked: a host that later removes the file leaves a dead video. Adding is limited to 20 per minute per client address.

## Property owners

```http
GET    /properties/:propertyId/owners        ?currentOnly=true&sort=&page=&limit=
POST   /properties/:propertyId/owners
PATCH  /properties/:propertyId/owners/:ownershipId
DELETE /properties/:propertyId/owners/:ownershipId
```

Owners can also be supplied inline on `POST /properties` via `owners[]`, which is when an agency usually knows them — property and ownership are created in one statement, so a property is never momentarily unowned and a bad owner rolls the property back with it.

`POST` body — required `clientId`. Optional: `share` (0–100), `isPrimary`, `kind`, `acquisitionPrice` (numeric string), `startDate`, `endDate`.

**Ownership is a state, not an event.** `kind` records the legal nature of the stake, which is independent of its size — a usufructuary holding 100% has very different rights from a full owner holding 100%:

| `OwnershipKind` | |
|---|---|
| `FULL` | pleine propriété |
| `USUFRUCT` | usufruit — right to use and draw income |
| `BARE` | nue-propriété — ownership without use |
| `INHERITANCE` | indivision successorale |

**A null `endDate` means current.** Ending an ownership is a `PATCH` setting `endDate`; the row stays as history, because selling a property should not erase who owned it. `DELETE` is for a row entered by mistake. `?currentOnly=true` narrows to open holdings.

**A client may own the same property more than once.** A partial unique index allows one *current* holding per client per property with unlimited closed ones behind it, so a sell-then-rebuy is recordable — the old constraint forbade it.

Two rules hold across current owners, and only the impossible cases are refused: **at most one primary** (409) and **shares totalling ≤ 100** (422). Shares are allowed to total less than 100, because an agency routinely knows one co-owner before the rest.

> `titleDeedRef` (titre foncier) lives on the **property**, not on any ownership — it outlives every transfer. It is returned in the back office and never in the public catalogue.

## Property expenses

```http
GET    /properties/:propertyId/expenses           ?category=&paidBy=&rebillable=&outstanding=&from=&to=&sort=&page=&limit=
GET    /properties/:propertyId/expenses/summary   ?category=&paidBy=&from=&to=
POST   /properties/:propertyId/expenses
GET    /properties/:propertyId/expenses/:expenseId
PATCH  /properties/:propertyId/expenses/:expenseId
DELETE /properties/:propertyId/expenses/:expenseId
POST   /properties/:propertyId/expenses/:expenseId/reimbursed     { at? }
POST   /properties/:propertyId/expenses/:expenseId/unreimbursed
GET    /properties/:propertyId/expenses/:expenseId/receipt
POST   /properties/:propertyId/expenses/:expenseId/receipt        multipart: file
DELETE /properties/:propertyId/expenses/:expenseId/receipt

GET    /expenses            ?propertyId=&category=&paidBy=&rebillable=&outstanding=&from=&to=&sort=&page=&limit=
GET    /expenses/summary    ?propertyId=&category=&paidBy=&from=&to=
GET    /expenses/:id
POST   /expenses/:id/reimbursed     { at? }
POST   /expenses/:id/unreimbursed
```

<a id="expenses"></a>
A light ledger of what a property costs. It holds both the **agency's own spend** to market the property (photos, ads, staging) and the **owner's property costs** the agency handles (syndic, TSC, TNB, insurance, repairs). Each line is a one-off entry; a managed unit's recurring charges are [gestion locative](#gestion-locative)'s.

`POST` body. Required: `category`, `label` (≤ 200), `amount` (a numeric string, more than 0), `incurredAt` (`YYYY-MM-DD`) and `paidBy` (`AGENCY` / `OWNER`). Optional: `currency` (default `MAD`), `rebillable` (default `false`), `chargedTo` (`TENANT` / `OWNER` / `AGENCY`: who bears it in [gestion locative](#gestion-locative) — rebilled on the tenant's next rent call, or deducted on the owner statement), `vendor`, `reference` (the supplier's invoice number) and `notes`. `PATCH` takes any of these fields; `null` clears `chargedTo`, `vendor`, `reference` or `notes`.

| `ExpenseCategory` | |
|---|---|
| `SYNDIC` | charges de copropriété |
| `TAX` | TSC / taxe d'habitation, TNB |
| `INSURANCE` | |
| `REPAIR` | a fix: plumber, electrician |
| `MAINTENANCE` | upkeep: cleaning, garden, pool |
| `UTILITIES` | water, electricity, internet |
| `MARKETING` | photos, ads, staging, signage |
| `LEGAL` | notary, certificates, land-registry extracts |
| `OTHER` | |

- **Whose money it was.** `paidBy` records who paid. An agency-paid line can be **`rebillable`**, meaning the owner owes it back. Billing back an owner-paid line is a **422**. These rules are checked on the line as it would be after the edit, so a `PATCH` can't produce an impossible state.
- **Paid back.** `reimbursed` sets `reimbursedAt` (`at`, default today in Casablanca). It applies only to a rebillable line (otherwise **422**) and can't be dated before the expense (**422**). Marking a line that's already marked changes nothing: the first date stands. `unreimbursed` clears a reimbursement recorded by mistake. A reimbursed line can't stop being rebillable, or be re-dated after its reimbursement, until it's unreimbursed.
- **Filters.** `rebillable=true|false`. `outstanding=true` returns rebillable lines not yet paid back, i.e. what owners still owe. `from` / `to` filter on `incurredAt`, with `to` excluded. Sorts: `newest` (the default, by date spent), `oldest`, `amount_desc`. On the nested routes, the route's property always wins over `?propertyId`.
- **Each line** comes back as `{ id, propertyId, category, label, amount, currency, incurredAt, paidBy, rebillable, reimbursedAt, vendor, reference, notes, hasReceipt, createdById, createdAt, updatedAt, property: { id, propertyRef, title, city } }`.
- **`summary`** gives totals per currency, exact to the centime, as `[{ currency, total }]`: `total`, `paidByAgency`, `paidByOwner`, `rebillable`, `outstanding`, `byCategory` (every category is present, possibly empty) and `count`, plus the `period` it covers.
- **The receipt** is one optional file per line: PDF, JPEG, PNG or HEIC, up to 15 MB, checked by content (anything else is **422**). Uploading again replaces it. It's stored privately like a signed scan and only ever **streamed through the API** (`Cache-Control: private, no-store`). No URL is ever exposed, and deleting the line deletes its receipt.
- **`DELETE`** is for a line entered by mistake.

There are no timeline events: a cost line isn't an interaction with anyone, and `createdById` / `updatedAt` already record who and when.

Permissions: **`expense:read`**, **`expense:create`** and **`expense:update`** (which includes the receipt) are granted to every role. **`expense:delete`** and **`expense:settle`** (reimbursed and unreimbursed) are OWNER and MANAGER only.

## Listings

```http
GET   /listings?status=&transactionType=&propertyId=&assignedToId=&hasMandate=
POST  /listings
GET   /listings/:id
PATCH /listings/:id
POST  /listings/:id/publish
POST  /listings/:id/reserve
POST  /listings/:id/close
POST  /listings/:id/withdraw
```

`POST` body — required: `propertyId`, `transactionType`.
Optional: `price` (numeric string), `currency` (3 uppercase, default `MAD`), `isPriceOnRequest`, `deposit`, `availableFrom`, `assignedToId`. A `DAILY_RENT` listing's stay terms: `price` is the nightly rate; `cleaningFee`, `minNights` (1–365), `maxGuests` (1–50), `checkInTime` / `checkOutTime` (`HH:MM`; absent on create, the agency's [defaults](#agency-defaults), `15:00` / `11:00` unless changed; `null`: none). Seasons and quotes: [Reservations](#reservations). A `DAILY_RENT` listing is never closed (`close` → **422**): its stays go on the calendar; withdraw it to take it off the market.

**`isExclusive` and `commissionRate` are read-only** — derived from the listing's ACTIVE [mandate](#mandates) (its type, and the seller's or landlord's fee rate). They are still accepted on `POST` and `PATCH`, so older clients do not break, but ignored; set them on the mandate.

**Status is never writable.** It moves only through the four actions, so illegal jumps are impossible by construction. `propertyId` and `transactionType` are immutable after creation — together they key the live-listing index.

Every listing response carries **`viewsLast30Days`** — visits to its public page over the last 30 days, today included ([Listing statistics](#listing-statistics)). `sort=most_viewed` orders by every view still kept (up to `LISTING_VIEW_RETENTION_DAYS`), most first.

## Listing statistics

```http
GET /listings/:id/stats?from=&to=        listing:read
GET /properties/:id/stats?from=&to=      property:read — every view of its page, with or without a listing named
```

How a listing is seen on the agency's public site, and what that led to. Back office only — never shown to visitors. Design: [LISTING-STATS.md](LISTING-STATS.md). Views come from the [page-view beacon](#page-view-beacon) the public site sends.

`from` / `to` are agency days (`YYYY-MM-DD`, both included): by default today and the 29 days before; `from` after `to`, or more than **400** days, is **422**. Another agency's listing or property is **404**.

```json
{
  "period":   { "from": "2026-09-21", "to": "2026-10-20" },
  "totals":   { "views": 412, "uniques": 301 },
  "daily":    [ { "day": "2026-09-21", "views": 9, "uniques": 7 }, … ],
  "bySource": [ { "source": "AVITO", "views": 188 }, { "source": "DIRECT", "views": 97 }, … ],
  "byDevice": [ { "device": "MOBILE", "views": 301 }, … ],
  "byHour":   [ { "hour": 0, "views": 2 }, … { "hour": 23, "views": 11 } ],
  "funnel":   { "views": 412, "leads": 9, "viewings": 5, "viewingsDone": 3, "offers": 1 }
}
```

- `daily` has every day of the period (zero-filled); `byHour` all 24 hours, on the agency's clock (Africa/Casablanca).
- **`uniques`** counts distinct visitors **per day** — the visitor hash changes daily by design — so a period's uniques are the sum of its days': someone who comes back on three days counts three times.
- `source`: `AVITO` `MUBAWAB` `FACEBOOK` `INSTAGRAM` `WHATSAPP` `GOOGLE` `OTHER_SITE` `DIRECT` (no referrer) `INTERNAL` (the agency's own site). `device`: `MOBILE` `TABLET` `DESKTOP`.
- `funnel` over the same days: enquiries from the website on the listing (`leads`), visits booked and not cancelled (`viewings`) and of those done, offers made — for a property, across its listings.

### Lifecycle

```
DRAFT ──publish──▶ ACTIVE ──reserve──▶ UNDER_OFFER
  │                  │                     │
  │                  └───────close─────────┴──▶ SOLD | RENTED   (terminal)
  └──────────────withdraw──────────────────────▶ WITHDRAWN ──publish──▶ ACTIVE
```

- `close` derives its target from the transaction type: `SALE` → `SOLD`, `RENT`/`DAILY_RENT` → `RENTED`. No body.
- `publish` stamps `publishedAt` once; republishing keeps the original date.
- All four are idempotent.

### Publish gates

`publish` returns **422 listing every failing reason at once**:

```json
{ "code":"VALIDATION_FAILED",
  "details": { "publish": [
    "Set a price, or mark the listing as price-on-request",
    "The property needs at least one photo" ]}}
```

The third gate is an archived property. Drafts may stay incomplete — that is what `DRAFT` is for.

### One live listing per type

A property may hold only one listing in `DRAFT`/`ACTIVE`/`UNDER_OFFER` per transaction type. A second returns **409**:

```json
{ "code":"CONFLICT", "message":"This property already has a live SALE listing" }
```

A long-term `RENT` and a seasonal `DAILY_RENT` coexist happily, and re-listing after `SOLD` creates a new row that keeps its own price history.

## Listing marketing

```http
GET /listings/:id/brochure?lang=&output=              listing:read — A4 PDF to send a client
GET /listings/:id/social/:format?lang=&output=        listing:read — JPEG to post
```

Made **on demand** from the listing as it is now: nothing is stored, numbered or signed. A brochure is not a [document](#documents), and asking again after an edit gives the new one. Code: `src/catalogue/listing-marketing/`.

| `:format` | Size | For |
|---|---|---|
| `thumbnail` | 1080×1080 | a feed post or grid thumbnail: the photo, price, place and four key facts |
| `cover` | 1080×1350 | the first slide of a carousel (4:5): the photo above, title, price and facts on a card below |
| `story` | 1080×1920 | a story or reel cover (9:16), with a call-to-action. Text stays clear of the top and bottom ~250 px, where the apps draw their controls |

- **What they show** is what the [public catalogue](#public-catalogue) shows, never more: no address, title deed, commission or owner. Every picture carries the agency's logo (or its name, with no logo). The brochure adds the description, up to four more photos, every known characteristic, the amenities and a contact card: the assigned agent's public profile (`title`, `whatsapp`, `email` from [their profile](#your-own-profile)) when the listing has an ACTIVE assignee, otherwise the agency's phone, email and `websiteUrl`.
- **The quick recap** (key facts) is, in order: bedrooms, bathrooms, living area (else total area), guests (`DAILY_RENT`), plot, parking. Zero and unknown values are left out. For land (`TERRAIN`, `FERME`) the plot comes first and there are no rooms. A social picture shows the first four. Prices print in whole units (`2 500 000 MAD`, `/ mois` for `RENT`, `/ nuit` for `DAILY_RENT`), or *Prix sur demande*.
- **Status:** a listing `UNDER_OFFER`, `SOLD` or `RENTED` is stamped *Sous offre* / *Vendu* / *Loué* across the photo, so a "just sold" post comes from the same call.
- **`lang`** (`FR` `AR` `EN` `ES` `ZH`, default the agency's default language) picks the title and description: the [translation](#translations) when there is one, the original otherwise. Labels follow the text that was picked: English for `EN`, French for everything else. Arabic text runs right to left. Chinese prints only where the server has CJK fonts, and the Docker image has none.
- **`output=html`** returns the page the file is made from (self-contained, with the same CSP as [`/documents/:id/html`](#documents)), for previewing in the back office. It works without a browser on the server.
- **Photos:** the brochure's carry the agency's [watermark](#agency-settings) when it is on. A social picture's photo is left clean, because the logo is already in its frame.
- **Errors:** `404` for another agency's listing. `422` for a social picture of a property with no photo; a brochure without photos prints without them. `503 RENDERING_UNAVAILABLE` when this server has no Chromium, the renderer is busy, or the cover photo cannot be fetched: retry. A gallery photo, the agent's photo or the logo that cannot be fetched is left out, not fatal.

### The owner's report

```http
GET /listings/:id/owner-report?from=&to=&note=&lang=&output=     listing:read + viewing:read + offer:read — A4 PDF
```

What the agency did for the owner's property over a period, and what came of it — the page an agent sends the owner every few weeks. Made on demand, like the brochure.

- **Period:** `from` / `to` (`YYYY-MM-DD`). Default: from the day the listing went online (`publishedAt`, else its creation) to today. At most 400 days (`422` beyond, or when it ends before it starts).
- **What it shows:** who it is for (the property's current owners), the listing (photo, title, price, status, days online), the mandate it is marketed under (the ACTIVE one, else the latest signed), then the figures — views and visitors on the agency's site, enquiries, visits done, offers received (sales), active client searches it matches (counted to 50) — a chart of views per week (per month past 26 weeks), the visits one by one (date, interest, opinion on the price; the latest 12), how visitors found the price in all, the offers (date, amount, financing, status), the agent's `note` (free text, at most 1500 characters, printed as written) and the agent's contact.
- **Nobody is named:** no visitor, no buyer. Of a visit it shows the visitor's own answers from their [feedback form](#client-forms) when there are some, the agent's otherwise — the structured ones only (interest, price): free-text feedback and the agent's notes stay inside the agency.
- **Follows the plan:** the views and their chart need `LISTING_STATS`, the matching searches `REQUESTS`. Without them those parts are left out; the rest prints.
- `lang` sets the language of the whole page (English for `EN`, French otherwise); `output=html` as above.

### A buyer's selection

```http
GET /requests/:id/selection?listings=&lang=&output=     request:read + listing:read — A4 PDF
```

The listings an agent sends a client for one of their [requests](#client-requests), one card each — photo, place, price, the quick recap, the start of the description — under their search read back to them (type, categories, cities, budget, rooms, area, furnished), and signed with the contact card of whoever makes it (their public profile; the agency's when they have none). Made on demand; needs the `REQUESTS` module.

- **`listings`** — `a,b,c` (or repeated), at most 12, printed in that order. Absent: the listings already `SHARED` or `INTERESTED` for this request, most recent first. `422` when there are none either; `404` naming any listing not in the agency.
- **It marks nothing as shared.** Record that with `PUT /requests/:id/matches/:listingId` as before.
- Only what the public catalogue shows, photos watermarked as on the brochure. A listing `UNDER_OFFER`, `SOLD` or `RENTED` is stamped as such.

## Clients (CRM)

```http
GET   /clients?search=&type=&role=&tag=&source=&sort=&page=&limit=
GET   /clients/summary
POST  /clients                    409 POSSIBLE_DUPLICATE — see below
GET   /clients/duplicates?type=&firstName=&lastName=&companyName=&tradeName=&cin=&ice=&rc=&rcCity=&email=&phone=&excludeId=
GET   /clients/:id
GET   /clients/:id/duplicates
PATCH /clients/:id                409 POSSIBLE_DUPLICATE — see below
```

A client is **either a natural person or a legal entity**, chosen by `type`:

| `type` | Required | Allowed only on this branch |
|---|---|---|
| `INDIVIDUAL` | `firstName`, `lastName` | `sex`, `cin`, `maritalStatus`, `job` |
| `COMPANY` | `companyName` | `companyName`, `tradeName`, `legalForm`, `ice`, `rc`, `rcCity`, `taxId` |

Mixing the two is **422** — a company carrying a `cin`, or an individual carrying an `ice`, is refused with every offending field named at once. Both branches take `phone` (non-empty **array**), `email`, `notes`, `source`, `preferredPaymentMethod` (`TRANSFER` `CHEQUE` `CASH` `OTHER` — how they pay or are paid in [gestion locative](#gestion-locative)), `roles`, and the address fields `addressLine`, `addressCity`, `postalCode`, `country` (ISO 3166-1 alpha-2).

> **`type` is create-only.** A client with ownership history cannot be reinterpreted as a different kind of thing, so `PATCH` rejects it as an unknown field (**422**, `"property type should not exist"`).

`displayName` is **derived and read-only** — `"lastName firstName"` for a person, `companyName` for a company. It is what the list sorts by, so both kinds interleave alphabetically instead of companies clumping at one end.

`roles` is a **declared tag**, not derived from `PropertyOwnership`: the two may disagree, and ownership remains the source of truth for who actually holds what. What the records say a client is comes in **`tags`** instead — see [Client tags](#client-tags).

`search` matches the display name, either name, the raison sociale or nom commercial, `ice`, `rc`, `email`, `cin`, any phone number — **and the names, emails and numbers of the client's contacts**, so a gérant's phone finds their company. Case-insensitive, paginated (default 25, max 100).

A `PATCH` is validated against the **merged** row, not the body alone: `{"ice":"…"}` is a perfectly well-formed body and still **422** when the client is an individual.

**There is no `DELETE`.** `PropertyOwnership` cascades from `Client`, so deleting one would erase who owned what.

### Client tags

Every client response carries **`tags`** — what the agency's records say the client is **right now**, computed on every read, never typed in and never stale. In this order:

| Tag | Label | The client has it when… |
|---|---|---|
| `OWNER` | Propriétaire | they hold a current ownership (an owner with no end date) |
| `SELLER` | Vendeur | they are in an ACTIVE sale mandate, **or** the seller at a signed compromis, **or** own a property listed for sale (`ACTIVE` / `UNDER_OFFER`) |
| `BUYER` | Acheteur | they have an ACTIVE sale request, **or** an open sale deal, **or** are the buyer at a signed compromis — after the acte, an `OWNER` instead |
| `TENANT` | Locataire | they are the tenant on a **running** lease, **or** have an ACTIVE rental request (`RENT` / `DAILY_RENT`), **or** an open rental deal |
| `LANDLORD` | Bailleur | they are the landlord on a running lease, **or** in an ACTIVE rental mandate, **or** own a property listed for rent |

A **running** lease has started and is not past its `durationMonths` (none: open-ended). A client can carry several tags, or none — a contact with nothing going on. Tags are separate from the hand-set `roles` (and their `?role=` filter): those stay what an agent said — investor, developer, partner.

**`?tag=`** keeps clients carrying **any** of the tags given — repeat it (`?tag=BUYER&tag=TENANT`) or comma-separate (`?tag=buyer,tenant`, any case); it combines with `search`, `type`, `role` and `source`. An unknown tag is **422**.

### Clients summary

`GET /clients/summary` — the clients page's numbers, over the **whole agency** (the list's filters do not apply):

```json
{
  "total": 412,
  "byType":   { "INDIVIDUAL": 371, "COMPANY": 41 },
  "byTag":    { "OWNER": 96, "SELLER": 38, "BUYER": 121, "TENANT": 14, "LANDLORD": 22 },
  "untagged": 180,
  "bySource": { "WEBSITE": 120, "AVITO": 60, "MUBAWAB": 12, "WHATSAPP": 40, "WALK_IN": 140, "INSTAGRAM": 25, "REFERRAL": 10, "OTHER": 5 },
  "new":      { "last30Days": 27, "previous30Days": 19 }
}
```

`byTag` counts overlap (an owner selling is in both `OWNER` and `SELLER`); `untagged` is the clients with no tag. Every type and source key is present, zeros included. `new` compares the last 30 days with the 30 before. Permission: `client:read`.

### Possible duplicates

Design: [CLIENT-DUPLICATES.md](CLIENT-DUPLICATES.md). Duplicates are looked for **within your agency only** — a client of another agency is never matched or listed.

A client is matched on its phones (any spelling: `06 12…`, `+212 6…`, `00212…` are one number), `cin`, `ice`, `rc` at its `rcCity`, `email` (any case) — **strong** — and its name (any case, accents or word order) — **weak**. When `POST /clients` would create a client sharing a strong field with an existing one, it is **409**:

```json
{ "code": "POSSIBLE_DUPLICATE",
  "message": "This looks like Alami Karim, already a client of the agency",
  "details": {
    "candidates": [ { "id": "…", "type": "INDIVIDUAL", "displayName": "Alami Karim", "roles": [], "phone": ["0612345678"],
                      "email": null, "cin": "AB123456", "ice": null, "photoThumbnailUrl": null, "createdAt": "…",
                      "matchedOn": ["CIN", "PHONE", "NAME"], "strong": true } ],
    "override": { "confirmNotDuplicate": true } } }
```

Open the existing client, or send the same body again with **`"confirmNotDuplicate": true`** (never stored; the `CLIENT_CREATED` activity records `metadata.notDuplicateOf`). A name-only match is listed (`strong: false`) but never blocks. Candidates come strongest first, then by fields shared, then newest; at most 20.

- **`PATCH`** is checked only on what it **adds** — a new phone, a CIN typed in — and overridden the same way; an edit that adds no identifier is never stopped by a duplicate that already exists.
- **`GET /clients/duplicates`** — what a form holds so far, checked while the agent types; nothing is saved. Every field optional; `phone` repeats (`?phone=…&phone=…`); `type` (default `INDIVIDUAL`) decides whether the names are a person's or a company's; `excludeId` leaves out the client being edited. Returns `{ candidates, wouldBlock }` — `wouldBlock` is whether `POST` would answer 409.
- **`GET /clients/:id/duplicates`** — `{ candidates }`, the agency's other clients this one may duplicate (never itself): for the client page.
- Converting a lead checks too — see [Contact messages](#contact-messages-lead-inbox).

### Client photo

```http
POST   /clients/:clientId/photo     multipart/form-data, field "file"
DELETE /clients/:clientId/photo
```

One image per client — a portrait for a person, a logo for a company. `POST` **replaces** whatever was there; both verbs return the full client. At most **8 MB**, and the type is decided by **sniffing the bytes**, never the declared `Content-Type`, so a payload named `.jpg` is **422**.

Responses carry `photoUrl` and `photoThumbnailUrl` (200×200, cropped), both `null` when there is no photo. Both are **derived at render time** — the stored key is never returned, which is what guarantees the original, EXIF and all, is not reachable.

Authorisation is the client's: `client:read` to see it, `client:update` to change it. A photo pushed at another agency's client is **404**, refused before a single byte is buffered.

### Client contacts

```http
GET    /clients/:clientId/contacts
POST   /clients/:clientId/contacts
PATCH  /clients/:clientId/contacts/:contactId
DELETE /clients/:clientId/contacts/:contactId
```

The people to talk to at a client — the gérant who signs, the comptable who pays. `POST` requires `firstName`, `lastName` and `phone` (non-empty **array**); optional `role` (free text — titles vary), `email`, `isSignatory`, `isPrimary`, `notes`.

At most **one primary contact per client**; a second is **409**. Returned whole, never paged, newest-primary first. Not restricted to companies: a spouse, an assistant or an heir is worth recording against an individual too.

Contacts **can** be deleted — nothing references one, so removing someone who left destroys no history.

## Contact messages (lead inbox)

> Website intake (docs/PUBLIC-FORMS.md) lands here too: `source` `PROPERTY_SUBMISSION` carries `propertySubmission` (the property as the owner described it), `RENTAL_APPLICATION` carries `rentalApplication` (`{ id, status, listingId, clientId }`). Converting such a lead — or linking it to a client with `PATCH { clientId }` — names the application's applicant.
>
> `POST /contact-messages/:id/property` `{ title? }` — makes a `PROPERTY_SUBMISSION` a **DRAFT property** owned by the client the lead became, through `POST /properties`' own path (ref, slug, the plan's room, `OWNERSHIP_CHANGED`). `title` defaults to "Appartement à Kénitra"; the asking price and availability go in `brainstorm`. **409** before the lead is converted (with the route to convert it) and once done; **422** on another kind of lead. Returns `{ property, message }`. `lead:convert` and `property:create`.

```http
GET   /contact-messages?status=&source=&assignedToId=&listingId=&page=&limit=
GET   /contact-messages/:id
PATCH /contact-messages/:id
POST  /contact-messages/:id/convert
```

A stay asked for on the website ([public stays](#public-stays)) is a lead with `source` `STAY_REQUEST` carrying `stayStartDate`, `stayEndDate`, `adults` and `children` (null on any other lead).

`PATCH` accepts **only** `status`, `assignedToId`, `clientId`. The visitor's own words (`body`, `phone`, names) are immutable — a lead is a record of what someone actually sent. `assignedToId` and `clientId` are validated against your agency (422 otherwise). `"assignedToId": null` unassigns the lead; `"clientId": null` is **422** — unlinking would let the lead be converted a second time.

`POST …/convert` creates a Client from the message, copying name, phone and email so the two can never disagree, recording `source: WEBSITE`, and linking them. The client is always `type: INDIVIDUAL` — a contact form is a person writing. `sex` is **optional** (`{"sex":"MALE"}`); it was required only while the column was `NOT NULL`, so an agent who does not know is no longer made to guess. Converting twice → **409**.

A lead from someone the agency already has — same phone or email — is **409 `POSSIBLE_DUPLICATE`** naming them ([Possible duplicates](#possible-duplicates)), with `details.linkInstead`: link the lead to that client with `PATCH /contact-messages/:id { "clientId": "…" }` rather than create a second one. `{"confirmNotDuplicate": true}` converts anyway.

## Activities

```http
GET   /activities?clientId=&propertyId=&listingId=&contactMessageId=&taskId=&viewingId=&dealId=
               &membershipId=&source=&type=&event=&from=&to=&sort=&page=&limit=
POST  /activities
GET   /activities/:id
PATCH /activities/:id
POST  /activities/contact-click
```

The interaction log. One list, **filtered into timelines** — `?clientId=` is a client's history, `?listingId=` a listing's, `?contactMessageId=` a lead's. Filters combine with AND; `from`/`to` bound `occurredAt` (inclusive / exclusive). Sorted `newest` (default) or `oldest` by `occurredAt`, paginated.

`?clientId=` also returns activities on **leads that were converted into that client**, so the enquiry that started the relationship stays on the client's timeline.

Every entry has a `source`:

| `source` | Written by | Editable |
|---|---|---|
| `MANUAL` | an agent, through `POST /activities` | `PATCH` `type`, `direction`, `subject`, `body`, `occurredAt`, `durationMinutes` — never its links |
| `SYSTEM` | the action itself, in the same transaction | **never** — `PATCH` is **422**; log a manual note beside it |

There is **no `DELETE`** for either: a log you can erase is not a log.

**Manual entries.** `POST` requires `type` (any `ActivityType` except `SYSTEM`) and `body`; optional `direction` (default `OUTBOUND`), `subject`, `occurredAt` (when it happened, if not now), `durationMinutes`. It must link to **at least one** of `clientId`, `propertyId`, `listingId`, `contactMessageId`, `taskId`, `viewingId`, `dealId` — none is **422** — and each id is checked against your agency (**422** naming the field otherwise). The author (`membershipId`) is the caller.

**System entries.** Each carries an `event`, a one-line `body` rendered at write time (French by default), and structured `metadata` for clients that want their own wording:

| `event` | Written when | Links | `metadata` |
|---|---|---|---|
| `LEAD_RECEIVED` | a visitor submits `POST /public/contact` | lead, listing? | — (`direction: INBOUND`, `membershipId: null`) |
| `LEAD_ASSIGNED` | a lead's assignee **changes** (re-sending the same one is not an event) | lead | `{ from, to }` (`to: null` = unassigned) |
| `LEAD_CONVERTED` | `POST /contact-messages/:id/convert` | lead, client | — |
| `CLIENT_CREATED` | `POST /clients` (a converted lead records `LEAD_CONVERTED` instead) | client | — |
| `CLIENT_FORM_SUBMITTED` | a client sends back a [client form](#client-forms) (`direction: INBOUND`, `membershipId: null`) | client | `{ clientFormId, created, changed, requestId }` |
| `LISTING_PUBLISHED` | publish / republish | listing, property | `{ from, to, firstPublication }` |
| `LISTING_STATUS_CHANGED` | reserve / close / withdraw, and the archive cascade | listing, property | `{ from, to, cause? }` — `cause: PROPERTY_ARCHIVED` |
| `OWNERSHIP_CHANGED` | an owner is added (incl. with a new property), edited, ended (`endDate` set) or removed | property, client | `{ change: ADDED`/`UPDATED`/`ENDED`/`REMOVED, ownershipId }` |
| `TASK_COMPLETED` | `POST /tasks/:id/complete` | task + the task's own links | — |
| `CONTACT_CLICKED` | `POST /activities/contact-click` | client or lead | `{ channel, to, clientContactId? }` |
| `REQUEST_MATCH_SHARED` | a listing is first shared for a request ([Matching](#matching)) | client, listing, property | `{ requestId, score }` |
| `VIEWING_SCHEDULED` | a visit is booked or rescheduled ([Viewings](#viewings)) | viewing, client, listing, property | `{ scheduledAt, rescheduledFrom? }` |
| `VIEWING_DONE` / `VIEWING_NO_SHOW` / `VIEWING_CANCELLED` | `complete` / `no-show` / `cancel` | viewing, client, listing, property | `{ scheduledAt, interest?, priceFeedback?, reason? }` |
| `DEAL_STAGE_CHANGED` | a deal opens (`from: null`) or moves ([Deals](#deals)) | deal, client, listing?, property? | `{ from, to, value?, lostReason? }` |

An action that is refused (a **409**, a **422**) leaves no entry: the action and its entry commit together or not at all.

### Click-to-contact

```http
POST /activities/contact-click   { channel: CALL|WHATSAPP|EMAIL, clientId? | contactMessageId?, clientContactId? }
```

Sent by a call / WhatsApp / email button **before** it follows its `tel:` / `wa.me` / `mailto:` link. Name **exactly one** of `clientId` / `contactMessageId` (**422** otherwise); `clientContactId` narrows a client to one of its people and requires `clientId`.

The number or address is **resolved from the record**, never taken from the body — `metadata.to` is what was actually dialled (the first phone on file, or the email). A record with nothing to dial on that channel is **422**; another agency's record is **404**.

It records an **attempt**, not a conversation (`type` is the channel, `direction: OUTBOUND`); offer the agent to log the outcome as a manual entry. **201** when recorded; **200** with the existing entry when the same member clicked the same channel on the same record within 60 seconds, so a double click is one entry.

## Tasks

```http
GET   /tasks?status=&priority=&assignedToId=&overdue=&dueBefore=&dueAfter=
            &clientId=&propertyId=&listingId=&contactMessageId=&requestId=&viewingId=&dealId=&search=&sort=&page=&limit=
POST  /tasks
GET   /tasks/:id
PATCH /tasks/:id
POST  /tasks/:id/complete
POST  /tasks/:id/cancel
POST  /tasks/:id/reopen
```

Any piece of work owed by the agency — about a client, a listing, a lead, a client request, **or nothing in particular**. Every link (`clientId`, `propertyId`, `listingId`, `contactMessageId`, `requestId`, `viewingId`, `dealId`) is optional and none is required; each given id is checked against your agency (**422** naming the field). A response also carries `reservationId`: the stay a cleaning task was planned for ([reservations](#reservations)); it is set by the system, never sent.

`POST` requires `title`; optional `description`, `priority` (`LOW` `NORMAL` `HIGH`, default `NORMAL`), `dueAt`, `remindAt`, `assignedToId`. **Assignment:** absent assigns the task to its creator; `null` leaves it unassigned (an agency-wide to-do); an id must be a member of your agency.

`PATCH` edits the same fields and the links; **`null` clears** any optional one (`"dueAt": null`, `"clientId": null`…). Unlike activity links, task links are editable — re-attaching a to-do is planning, not rewriting history.

**Status moves only through the actions**, as listings do:

| Action | From → to | Notes |
|---|---|---|
| `complete` | `OPEN` → `DONE` | stamps `completedAt`; records `TASK_COMPLETED` on the task's timelines |
| `cancel` | `OPEN` → `CANCELLED` | |
| `reopen` | `DONE` / `CANCELLED` → `OPEN` | clears `completedAt` |

Each is idempotent (already there → **200**, unchanged), an illegal move is **422**, and a concurrent move is **409**. There is no `DELETE` — a cancelled task is history.

Responses add **`isOverdue`** — `OPEN` and past `dueAt` — derived on every read, never stored.

**Filters.** `assignedToId` takes a membership id, **`me`** or **`none`**. `overdue=true` keeps only overdue tasks. `dueBefore` / `dueAfter` bound `dueAt`: the server does not guess what "today" means in your timezone, so "my tasks today" is `?assignedToId=me&status=OPEN&dueBefore=<end of your today>`. `search` matches the title. Sorts: `due` (default — soonest first, undated last, then priority), `priority` (HIGH first), `newest`, `oldest`.

**Reminders.** When a task's `remindAt` comes (within the last 24 h), the assignee (or, if unassigned, its creator) gets a `TASK_REMINDER` [notification](#notifications), emailed at once unless they turned deadlines off. The response's `reminderQueuedAt` says it went out. Changing `remindAt` **re-arms** it. Only `OPEN` tasks are reminded, and only ACTIVE members. `NOTIFICATION_SWEEP_ENABLED=false` stops the sweep in an instance.

## Client requests

```http
GET   /requests?clientId=&status=&transactionType=&assignedToId=&horizon=&sort=&page=&limit=
GET   /requests/forecast?status=&transactionType=&assignedToId=
POST  /requests
GET   /requests/:id
PATCH /requests/:id
```

The demand side: what a client is looking for, and **by when**. `POST` requires `clientId` (a client of your agency, **422** otherwise) and `transactionType`. Every criterion is optional, and an absent one matches anything:

| Field | Meaning |
|---|---|
| `categories` | any of these `PropertyCategory` values; empty = any |
| `cities` | any of these; matched **ignoring accents and case** (`kenitra` finds `Kénitra`); empty = anywhere |
| `budgetMin`, `budgetMax`, `currency` | numeric strings, default `MAD`. The ceiling **excludes**; the floor is a preference and does not. `budgetMin > budgetMax` is **422** (judged against the merged row on `PATCH`) |
| `minBedrooms`, `minBathrooms`, `minTotalArea` | at least |
| `requiredAmenities` | all of these |
| `isFurnished` | `true` / `false`; absent or `null` = either |
| `notes`, `assignedToId` | as on tasks: absent assigns the creator, `null` leaves it unassigned |

### When: an exact date or a timeframe

A client either knows the date — `targetDate: "2026-11-30"` — or gives a rough **`timeframe`**: `WITHIN_1_MONTH`, `MONTHS_1_3`, `MONTHS_3_6`, `MONTHS_6_12` or `LATER`. Sending both is **422**.

A timeframe is stored as **the end of its window, counted from the day it was set** — "within 3 to 6 months" said today is a `targetDate` six months out — and the response flags it with `targetDateIsEstimate: true` and keeps the `timeframe` the client actually gave. `LATER` has no end, so its `targetDate` is `null`. One stored date means sorting, overdue and the forecast all read the same thing.

On `PATCH`, a new `targetDate` replaces the timeframe, a new `timeframe` replaces the date (re-measured from today), and `"targetDate": null` or `"timeframe": null` clears the whole "when". Nothing is changed by time passing: a request is never cancelled because its date went by.

Every response adds, computed on read against **today in Africa/Casablanca**:

- **`horizon`** — the window the request is in *today*: `OVERDUE`, `WITHIN_1_MONTH`, `MONTHS_1_3`, `MONTHS_3_6`, `MONTHS_6_12`, `LATER`, or `UNDATED` (no date, no timeframe). It moves as time passes — a "3–6 months" request becomes `MONTHS_1_3` three months later. Windows are contiguous and their upper bound inclusive, so a timeframe set today is in the window it names.
- **`isOverdue`** — `ACTIVE` and past its date.

`?horizon=` filters by window; `sort=target` (default) puts whoever needs something soonest first, undated last; `newest` / `oldest` also accepted. `status` moves freely through `PATCH` (`ACTIVE` `PAUSED` `FULFILLED` `CANCELLED`). There is **no `DELETE`**.

### The forecast

`GET /requests/forecast` counts demand per window, from today:

```json
{
  "asOf": "2026-10-10",
  "status": "ACTIVE",
  "total": 5,
  "windows": [
    { "horizon": "OVERDUE",        "from": null,         "to": "2026-10-09", "count": 1, "budgets": [] },
    { "horizon": "WITHIN_1_MONTH", "from": "2026-10-10", "to": "2026-11-10", "count": 1,
      "budgets": [{ "currency": "MAD", "requests": 1, "budgetMin": "900000.00", "budgetMax": "1300000.00" }] },
    { "horizon": "MONTHS_1_3",     "from": "2026-11-11", "to": "2027-01-10", "count": 0, "budgets": [] }
  ]
}
```

All seven windows always appear, in that order. `budgets` sums the budget range per currency over the requests that have one (`requests` says how many). It counts `ACTIVE` requests unless `?status=` says otherwise, and takes the same `transactionType` and `assignedToId` (`me` / `none`) filters as the list. A window's `count` is exactly the total of `GET /requests?horizon=<that window>`.

## Client forms

```http
POST /client-forms                       send one — client:create (+ the kind's, below)
GET  /client-forms?clientId=&kind=&status=&mandateId=&viewingId=&dealId=&reservationId=&listingId=&toReview=&page=&limit=
GET  /client-forms/:id
POST /client-forms/:id/revoke            client:create
POST /client-forms/:id/accept            { note? }   an OFFER sent back → the offer — offer:create
POST /client-forms/:id/dismiss           { note }    an OFFER sent back, not taken further — offer:create
```

A form has a **`kind`** (default `FICHE`) — what it asks, and the one thing it is attached to. Design: [PUBLIC-FORMS.md](PUBLIC-FORMS.md).

| `kind` | Send with | Goes to | Takes also | The client's answers |
|---|---|---|---|---|
| `FICHE` | — | `clientId`, or a new client | — | their fiche and a request (below) |
| `MANDATE_DETAILS` | `mandateId` (a DRAFT) | a party — `clientId`, default the first owner | `mandate:update` | the parties' fiches, the title; `answers.otherOwners` |
| `VIEWING_FEEDBACK` | `viewingId` (DONE) | its client | `viewing:update` | `viewing.clientInterest` / `clientPriceFeedback` / `clientFeedback` |
| `OFFER` | `dealId` (SALE, open, no live offer) | its client | `offer:create` | held in `answers` until accepted or dismissed |
| `RENTAL_APPLICATION` | `listingId` (RENT, on the market) | `clientId` (required) | — | a [rental application](#rental-applications) (`rentalApplicationId`) |
| `GUEST_CHECKIN` | `reservationId` (DAILY_RENT, OPTION / CONFIRMED) | its client | `reservation:update` | the stay's guests and `expectedArrivalTime` |
| `REVIEW_REQUEST` | `dealId` (WON) | its client | `deal:update` | a PENDING [testimonial](#website-testimonials), linked to the client and the deal |

Another kind's target, or a FICHE's `clientType` / `includeRequest` / `prefill` on another kind, is **422**; a target that cannot take the form now (a signed mandate, a visit not yet done, a deal with a live offer, a deal not WON for a review…) is **422** naming why. `expiresInDays` defaults to 14, or 7 for `VIEWING_FEEDBACK` and `OFFER`. A new form of a kind about the same thing and client revokes the open one. The email (with `sendEmail`) is worded for the kind.

**Reviewing an OFFER.** A buyer's offer is never made by the link: it waits, sent back with its terms in `answers` (`amount`, `currency`, `financing`, `conditions`, `validUntil`, `madeAt`), listed by `?toReview=true`. `accept` makes it on the deal through [`POST /deals/:id/offers`](#offers)' own path — `from: CLIENT`, dated the day it was sent — and sets `offerId`; when the offer cannot be made (a live offer, a closed deal, its validity passed) the error is the offer's and the form stays to review. `dismiss` closes it with a `note`. Either sets `reviewOutcome` (`ACCEPTED` | `DISMISSED`), `reviewedAt`, `reviewedById`, `reviewNote`; reviewing twice is **422**.

### FICHE

A link an agent sends a client so they fill in **their own fiche** — and usually **what they are looking for** — on the agency's website. The agency starts it, the client finishes it: no lead step, the submission goes straight into the client's record and a request. The client's side is [on the public surface](#client-forms-public).

**Send** — body, all optional:
- **`clientId`** — an existing client: the form shows their record as it stands, and their answers update it. Absent: the form creates a new client.
- **`clientType`** — a new client's kind, `INDIVIDUAL` (default) or `COMPANY`; not with `clientId`.
- **`includeRequest`** — ask what they are looking for too (default `true`).
- **`prefill`** `{ client?, request? }` — what you already know about a **new** client, shown filled in (`client` with `clientId` is **422**: the record is the pre-fill). The same fields and validators as below; the other kind's fields are **422**.
- **`expiresInDays`** — 1–30, default 14.
- **`sendEmail`**, **`emailTo`** — also email the link (FR/EN, the agency's language) to `emailTo`, else the client's or the pre-filled email (**422** with none). Needs the agency's [`websiteUrl`](#agency-settings) (**422** without).

The response is the form plus **`token`** and **`url`** (`{websiteUrl}/fiche/{token}`, `null` without a website) — **shown this once**: only a hash of the token is stored, so a lost link is revoked and sent again. A new form for a client **revokes their open one**. Share the URL however suits the client (WhatsApp, SMS, email).

A form carries `state` — `OPEN`, `EXPIRED` (open past `expiresAt`), `SUBMITTED` (with the `clientId` and `requestId` it wrote) or `REVOKED` — and filters on it. `revoke` is idempotent; a submitted form cannot be revoked (**422**).

**What the client fills.** The fiche fields of their kind — a person: `firstName`, `lastName`, `sex`, `job`, `cin`, `maritalStatus`; a company: `companyName`, `tradeName`, `legalForm`, `ice`, `rc`, `rcCity`, `taxId`, `website`; both: `phone`, `email`, `addressLine`, `addressCity`, `postalCode`, `country`. Never `roles`, `notes` or `source` — the agency's view of them. The request: `transactionType`, `categories`, `cities`, `budgetMin`, `budgetMax`, `currency`, `minBedrooms`, `minBathrooms`, `minTotalArea`, `requiredAmenities`, `isFurnished`, `targetDate` or `timeframe`, `notes` (their own words).

**When it comes back:** a new client is created with `source: WEBSITE`, an existing one updated — judged as it will stand, like a `PATCH`, so a person still needs a name and everyone a phone (**422**). The request is created `ACTIVE`, **assigned to the member who sent the form**. Their timeline gets `CLIENT_FORM_SUBMITTED` (`{ clientFormId, created, changed, requestId }` — `changed` lists the fields an existing client's answers changed, to review), and the sender a `CLIENT_FORM_SUBMITTED` notification.

Permissions: `client:create` to send and revoke, `client:read` to list — every role — plus the kind's own (above).

## Rental applications

```http
GET   /rental-applications?listingId=&clientId=&status=&page=&limit=   lead:read
GET   /rental-applications/:id                                          lead:read
PATCH /rental-applications/:id    { status, note? }                     lead:update
```

A tenant's dossier for a RENT listing, typed: `moveInDate`, `durationMonths`, `adults`, `children`, `employmentStatus` (`PERMANENT` `FIXED_TERM` `SELF_EMPLOYED` `CIVIL_SERVANT` `STUDENT` `RETIRED` `UNEMPLOYED` `OTHER`), `employer`, `jobTitle`, `monthlyIncome` (net, per month) and `currency` (the listing's by default), the garant (`hasGuarantor`, `guarantorName`, `guarantorPhone`, `guarantorRelation`, `guarantorMonthlyIncome`), `message`, `consentAt`. From the website's [Apply button](#website-intake-public) (with `contactMessageId`; `clientId` once the lead is converted or linked) or from a [`RENTAL_APPLICATION` link](#client-forms) (`clientId` from the start, `form.id`). Each carries `client`, `contactMessage`, `listing` and `property` summaries.

`status`: `NEW` → `SHORTLISTED` → `ACCEPTED` | `DECLINED`, or `WITHDRAWN` (final). A decision can be revisited (`DECLINED` → `ACCEPTED`); `WITHDRAWN` goes nowhere (**422**). `ACCEPTED` and `DECLINED` are dated and signed (`decidedAt`, `decidedById`, `decisionNote` from `note`); every move is audited. Deciding writes nothing else — the lease is made from a deal, as always.

## Matching

```http
GET    /requests/:id/matches?decision=&page=&limit=          listings that answer a request
GET    /listings/:listingId/matches?decision=&page=&limit=   requests a listing answers
PUT    /requests/:id/matches/:listingId                      { status: SHARED|INTERESTED|REJECTED, notes? }
DELETE /requests/:id/matches/:listingId
```

Matches are **computed on every read**, never stored: a price change is reflected the moment it is made. Candidates are live listings — `ACTIVE` on an `ACTIVE` property, the public catalogue's own rule — of your agency, matched against `ACTIVE` requests.

A listing that **known**-ly fails any criterion is excluded: wrong transaction type, category or city, price above the ceiling, too few bedrooms / bathrooms / m², a missing required amenity, furnished-ness that differs, or a price in another currency than the budget (not comparable without a rate). A listing whose data is **missing** is kept, with a lower score and the field named in `unknown`: a property with no bedroom count recorded may well have three.

| Unknown | Score cost |
|---|---|
| `price` (price on request, or none set) | −10 |
| `bedrooms` | −15 |
| `bathrooms`, `totalArea` | −10 each |

`score` is 0–100; 100 is every criterion known and met. An unknown nobody asked about costs nothing. Results are ranked by score, then newest listing (request side) or nearest `targetDate` (listing side), and paged after ranking. A request-side item carries `listing` and `property` summaries with a derived `coverThumbnailUrl`; a listing-side item carries the `request`, with its `horizon`.

**Decisions** record what an agent did with a candidate — the one thing a query cannot re-derive. `PUT` sets it (any listing of your agency, matching or not — the `score` at that moment is stored); `DELETE` forgets it (**404** if there was none). `decision` on the list filters by it: absent hides `REJECTED` candidates, `REJECTED` / `SHARED` / `INTERESTED` show only those, `undecided` only those with none, `all` everything.

Sharing a listing **for the first time** stamps `sharedAt` and records `REQUEST_MATCH_SHARED` on the client's and the listing's timelines; moving on to `INTERESTED` keeps the share date, and sharing again records nothing new.

Permissions: `request:read` (plus `listing:read` for the match lists), `request:create`, `request:update` — every role.

## Viewings

```http
GET   /viewings?listingId=&clientId=&requestId=&dealId=&membershipId=&status=&from=&to=
              &upcoming=&orphaned=&sort=&page=&limit=
GET   /viewings/summary?listingId=&from=&to=
GET   /viewings/receipt-candidates?clientId=&date=
POST  /viewings/receipt            { clientId, viewingIds, locale? }   → the receipt document
POST  /viewings
GET   /viewings/:id
PATCH /viewings/:id
POST  /viewings/:id/confirm
POST  /viewings/:id/complete        { feedback?, interest?, priceFeedback? }
POST  /viewings/:id/no-show
POST  /viewings/:id/cancel          { reason? }
```

Operations rather than CRM: a client visiting a listing, shown by an agent. `POST` requires `listingId`, `clientId` and `scheduledAt` (ISO date-time); optional `durationMinutes` (5–480, default the agency's [`viewingDurationMinutes`](#agency-defaults), 30 unless changed), `membershipId` (the agent — absent: the caller; `null`: not yet decided), `contactMessageId` and `requestId` (where the visit came from), `dealId`, `notes`, **`fee`** (what the visit costs the client, a non-negative amount — default the agency's [`viewingFee`](#agency-defaults), `0`, free, unless changed; `0` when `currency` is not the agency's) and `currency` (default the agency's `defaultCurrency`). Every id is checked against your agency (**422** naming the field).

Each visit is numbered at booking — **`VIS-2026-0123`**, per agency, restarting every January — and carries **`propertyId`**, the property it shows, fixed at booking. There is no payment tracking: the fee is what the receipt states.

**Only a live listing takes a visit** — `ACTIVE` or `UNDER_OFFER`; anything else is **422**. A visit needs no deal: most happen long before anyone would call it one.

**An agent cannot be in two places at once.** Booking or rescheduling an agent onto a time that overlaps one of their open visits is **409**, naming the other visit's `viewingId`. Back to back (10:00–10:30 then 10:30) is fine; a visit with no agent clashes with nobody. Overlapping one of the agent's [appointments](#appointments) is **not** refused: `POST` and `PATCH` responses carry **`clashes`** listing them, as a warning.

**Status moves only through the actions:**

| Action | From → to | Writes |
|---|---|---|
| `confirm` | `SCHEDULED` → `CONFIRMED` | |
| `complete` | `SCHEDULED` / `CONFIRMED` → `DONE` | `completedAt`, and the only route that writes `feedback`, `interest` (`NONE` `LOW` `MEDIUM` `HIGH`), `priceFeedback` (`TOO_HIGH` `FAIR` `GOOD_VALUE`) |
| `no-show` | `SCHEDULED` / `CONFIRMED` → `NO_SHOW` | |
| `cancel` | `SCHEDULED` / `CONFIRMED` → `CANCELLED` | `cancelReason` |

Each is idempotent (already there → **200**, unchanged), an illegal move is **422**, a concurrent one **409**. There is no `DELETE`.

`PATCH` edits `scheduledAt`, `durationMinutes`, `membershipId`, `notes` (`null` clears those two), `fee` and `currency` while a visit is still open; a closed one is **422**. **Moving `scheduledAt` sends a `CONFIRMED` visit back to `SCHEDULED`** — the client confirmed the old time, not the new one.

**Withdrawing or closing a listing does not cancel its booked visits** — that is a phone call to make, not a side effect. Instead each open visit on a listing that can no longer be visited carries `isOrphaned: true`, and `?orphaned=true` lists exactly those. Responses also carry `ref`, `propertyId`, `fee`, `currency`, **`receipt`** (`{ id, number, status }` of the live receipt covering the visit, or `null`), `endsAt`, and summaries of the listing (with its property) and the client.

**Filters.** `membershipId` takes an id, `me` or `none`; `from` / `to` bound `scheduledAt` (inclusive / exclusive) — a calendar is `?membershipId=me&from=…&to=…`; `upcoming=true` keeps open visits not yet past. Sorts: `soonest` (default), `latest`, `newest`, `oldest`.

**Timelines.** Booking and rescheduling record `VIEWING_SCHEDULED` (a reschedule names `rescheduledFrom`), and `complete` / `no-show` / `cancel` record `VIEWING_DONE` (with the verdict), `VIEWING_NO_SHOW` and `VIEWING_CANCELLED` (with the reason) — each on the visit, the client, the listing and the property. Tasks and manual activities can link to a visit with `viewingId`.

### Receipts (bon de visite)

One receipt covers **one client's visits on one day** — the agency's day, in Casablanca time. `GET /viewings/receipt-candidates?clientId=&date=` lists that client's `CONFIRMED` and `DONE` visits on `date` (default today), to prefill the form; `POST /viewings/receipt` issues the [document](#documents), numbered **`BV-2026-0041`**:

- every visit must be this client's, of your agency, `CONFIRMED` or `DONE`, on one day — **422** listing every reason at once;
- a visit already on a live receipt is **409** (a partial unique index, so two racing receipts cannot both win);
- it needs the agency's [legal identity](#agency-settings) (**422** otherwise).

Its snapshot prints the visitor (name and CIN, or the company) and one line per visit — its number, time, the property's ref, category, title and **address**, the agent and the fee — with totals per currency. The address is the deliberate exception to "address is never returned": the visitor signs that they were shown *that* property.

**A receipt holds its visits.** While one is live, a visit's `fee`, `currency` and `scheduledAt` cannot change, and it cannot be cancelled or marked a no-show (**422** naming the receipt). Voiding the receipt (`POST /documents/:id/void`) frees them; the next receipt takes a new number. Its events (`DOCUMENT_GENERATED`, `DOCUMENT_SIGNED`, `DOCUMENT_VOIDED`) land on the visitor's timeline, with the visits in the metadata. `GET /documents?viewingId=` lists a visit's receipts, voided ones included.

Permissions: candidates `viewing:read`; issuing `viewing:update`.

### Feedback summary

`GET /viewings/summary?listingId=` — what visitors made of a listing (omit `listingId` for every listing, add `from` / `to` for a period):

```json
{
  "listingId": "…",
  "total": 5,
  "byStatus": { "SCHEDULED": 1, "CONFIRMED": 0, "DONE": 3, "NO_SHOW": 1, "CANCELLED": 0 },
  "interest": { "NONE": 0, "LOW": 1, "MEDIUM": 1, "HIGH": 1 },
  "priceFeedback": { "TOO_HIGH": 2, "FAIR": 1, "GOOD_VALUE": 0 },
  "tooHighRate": 0.67,
  "client": {
    "responses": 2,
    "interest": { "NONE": 0, "LOW": 1, "MEDIUM": 1, "HIGH": 0 },
    "priceFeedback": { "TOO_HIGH": 1, "FAIR": 1, "GOOD_VALUE": 0 },
    "tooHighRate": 0.5
  }
}
```

`client` is what visitors said themselves, from the [feedback form](#client-forms) (`VIEWING_FEEDBACK`), counted apart from the agent's read — over `DONE` visits that answered. A viewing carries it as `clientInterest`, `clientPriceFeedback`, `clientFeedback`, `clientFeedbackAt`; `complete` never touches it, and the form never touches the agent's.

`interest` and `priceFeedback` count `DONE` visits only. `tooHighRate` is the share of priced verdicts that said `TOO_HIGH` (`null` with none) — the number behind "why is this not selling".

Permissions: `viewing:read`, `viewing:create`, `viewing:update` — every role.

## Appointments

```http
GET   /appointments?membershipId=&clientId=&propertyId=&dealId=&saleId=&reservationId=&leaseId=&kind=&status=&from=&to=&sort=&page=&limit=
POST  /appointments
GET   /appointments/:id
PATCH /appointments/:id
POST  /appointments/:id/confirm
POST  /appointments/:id/complete      { outcome? }
POST  /appointments/:id/no-show
POST  /appointments/:id/cancel        { reason }
```

Every slot in the agenda that is not a property visit — rendez-vous, valuations, signings, the notary. Design: [APPOINTMENTS.md](APPOINTMENTS.md).

`POST` requires `kind` (`MEETING` `VALUATION` `MANDATE_SIGNING` `NEGOTIATION` `NOTARY` `KEY_HANDOVER` `PHOTO_SHOOT` `CALL` `OTHER`), `startsAt` and `endsAt` (ISO date-times; `endsAt` after `startsAt`, at most **12 hours** later — **422** otherwise). Optional: `title`, `location`, `externalAttendees` (people outside the agency, in words), `notes`, **`memberIds`** (whose calendars it fills — absent: the caller), **`clientIds`** (the buyer and the seller at the notary), and what it is about — `propertyId`, `listingId` (decides the property; a different `propertyId` with it is **422**), `dealId`, `mandateId`, `saleId`, `reservationId`, `leaseId` (a key handover for a stay or a lease). Every id is checked against your agency; members must be ACTIVE (**422** naming them).

**Overlaps are allowed.** `POST` and `PATCH` always save and return **`clashes`** — the open appointments and visits of the same members that overlap, each with `type` (`APPOINTMENT` / `VIEWING`), `id`, `kind`, `title`, `startsAt`, `endsAt` and the `membershipIds` it holds. Show them as a warning. Check a slot before saving with [`GET /calendar/clashes`](#calendar).

`PATCH` edits an open (`SCHEDULED` / `CONFIRMED`) appointment — **422** once done, missed or cancelled. `memberIds` / `clientIds` replace the lists; `null` clears `title`, `location`, `externalAttendees`, `notes` and any link. Moving it drops `CONFIRMED` back to `SCHEDULED`.

| Action | From → to |
|---|---|
| `confirm` | `SCHEDULED` → `CONFIRMED` |
| `complete` | open → `DONE`, with `outcome` and `completedAt` |
| `no-show` | open → `NO_SHOW` |
| `cancel` | open → `CANCELLED`, `reason` required |

Repeating an action is a no-op **200**; anything else off the graph is **422**. There is no `DELETE`. Responses carry `members` (with the person's name), `clients`, `property`, `deal`, `mandate` and `sale`.

Timeline: `APPOINTMENT_SCHEDULED`, `APPOINTMENT_DONE`, `APPOINTMENT_NO_SHOW`, `APPOINTMENT_CANCELLED` — one row per client in it, linked to its property, listing, deal, mandate and sale, `metadata.appointmentId`; an appointment with no client and nothing to be about writes none. Notifications: `APPOINTMENT_INVITED` (members added), `APPOINTMENT_RESCHEDULED` (members already in it), `APPOINTMENT_CANCELLED`, `APPOINTMENT_SOON` (within the hour).

Permissions: `appointment:read` / `:create` / `:update` — every role.

## Calendar

```http
GET /calendar?from=&to=&membershipId=&types=&includeCancelled=
GET /calendar/clashes?startsAt=&endsAt=&memberIds=&excludeAppointmentId=&excludeViewingId=
```

**`GET /calendar`** — one agenda: appointments, viewings, and open tasks with a due time, between `from` and `to` (ISO date-times; at most **62 days**). `membershipId`: `me` (default), a member's id, or `all`. `types`: `APPOINTMENT`, `VIEWING`, `TASK` (repeat or comma-separate; default all). Cancelled items only with `includeCancelled=true`.

```json
{ "period": { "from": "…", "to": "…" }, "membershipId": "…",
  "items": [ { "type": "APPOINTMENT", "id": "…", "kind": "NOTARY", "title": null, "status": "CONFIRMED",
               "startsAt": "…", "endsAt": "…", "membershipIds": ["…"], "clients": [{ "id": "…", "displayName": "…" }],
               "location": "Etude Benali", "property": { "id": "…", "propertyRef": "V0012", "title": "…" },
               "links": { "dealId": "…", "listingId": "…", "propertyId": "…" } } ] }
```

Items are in time order. A viewing's `endsAt` is its start plus its length; a task is a point (`endsAt` = `startsAt` = its due time); an appointment begun before `from` still shows if it runs into the window.

**`GET /calendar/clashes`** — what a slot would overlap, before anything is saved: `{ clashes }`, in the shape above. `memberIds` repeats; absent, the caller. `excludeAppointmentId` / `excludeViewingId` leave out the one being edited.

Permission: `appointment:read`.

## Online booking

```http
GET    /booking/profiles/:membershipId                   an agent's settings and hours (`me` or an id)
PUT    /booking/profiles/:membershipId                   { enabled?, timeZone?, minNoticeMinutes?, maxDaysAhead?, slotStepMinutes?, slug?, rules? }
POST   /booking/profiles/:membershipId/overrides         { date, startMinute?, endMinute? }
DELETE /booking/profiles/:membershipId/overrides/:id
GET    /booking/types?membershipId=
POST   /booking/types
PATCH  /booking/types/:id
GET    /bookings?membershipId=&from=&to=&page=&limit=
```

Each agent publishes their own bookable hours, and the agency's website lets a visitor book them ([public routes](#booking-public)). A booking **is** an appointment: it shows in `/calendar`, blocks the slot, and is confirmed, moved or cancelled with the [appointment](#appointments) routes. Design: [BOOKING.md](BOOKING.md).

**Profile.** `GET` answers the defaults (`saved: false`) before the first save. `rules` is the week: `[{ weekday, startMinute, endMinute }]`, with `weekday` 0 (Sunday) to 6 and minutes since local midnight (540 = 9:00). Several stretches a day leave a break. Overlapping stretches are **422**. When `rules` is sent it replaces the week. `timeZone` (IANA) defaults to the agency's. Limits: `minNoticeMinutes` 0–43200 (default 120), `maxDaysAhead` 1–365 (30), `slotStepMinutes` 5–240 (30). `slug` is the agent's address on the website. The first save makes one from their name when none is given; another member's slug is **409**.

**Overrides** are dates unlike their weekday. Without hours a date is a day off. With hours, they replace that weekday's hours for the date. The `GET` lists today's and later.

**Types** are what a visitor can book: `name`, `durationMinutes` (5–480) required; `slug` (made from the name if absent; unique per agent, else **409**), `description`, `kind` (the appointment's, default `MEETING`), `bufferBeforeMinutes` / `bufferAfterMinutes` (0–240, kept free around it), `locationMode` (`AGENCY` `VISITOR_ADDRESS` `PHONE` `VIDEO`), `location` (an address, or the video link, shown to the visitor only once booked), `position`. `PATCH { active: false }` takes a type off the website. Types are never deleted.

An agent appears on the website when they are ACTIVE, have a slug, `enabled: true`, and at least one active type.

Permissions: `booking:manage_own` (every role) for your own settings. Changing another member's takes `booking:manage_any` (OWNER, MANAGER), otherwise **403**. `GET /bookings` takes `appointment:read`. Everything here is the `CALENDAR` module.



```http
GET   /deals?clientId=&listingId=&propertyId=&requestId=&stage=&transactionType=&open=&assignedToId=&sort=&page=&limit=
GET   /deals/pipeline?transactionType=&assignedToId=&from=&to=
POST  /deals
GET   /deals/:id
PATCH /deals/:id
POST  /deals/:id/move            { stage, value?, lostReason? }
```

A client's path towards buying or renting. `POST` requires `clientId`; optional `listingId`, `propertyId`, `requestId`, `transactionType`, `value` (numeric string), `currency`, `expectedCloseAt` (`YYYY-MM-DD`), `notes`, `assignedToId` (absent: the creator; `null`: unassigned). Every id is checked against your agency (**422** naming the field).

- **With a listing**, the property and transaction type come from it; sending a different one is **422**.
- **Without one**, `transactionType` is required — a deal can stand on a property alone, before it is listed.
- A `requestId` must be one of **this client's** requests, of the same transaction type.
- **One open deal per client per listing:** a second is **409**. A deal that is `WON` or `LOST` frees the slot.

Every deal is born `NEW`. Responses add `isOpen` and **`nextStages`** — exactly the stages `move` would accept now, for a screen to offer as buttons.

### Moving a deal

`POST /deals/:id/move { stage }` is the only way a stage changes:

| Stage | Reached from |
|---|---|
| `QUALIFIED` | `NEW` |
| `VIEWING` | `NEW`, `QUALIFIED` |
| `OFFER` | `QUALIFIED`, `VIEWING` |
| `COMPROMIS` | `OFFER` — sales only |
| `ACTE` | `COMPROMIS` — sales only |
| `WON` | `ACTE` for a sale; `OFFER` for a rent or daily rent |
| `LOST` | any open stage |

A deal may also move **back to any earlier open stage** — an offer falls through and the deal returns to `VIEWING`. `WON` and `LOST` are **final**: a deal won by mistake, or lost and revived, is a new deal. A refused move is **422** naming the legal ones; moving to the current stage is a no-op **200**; a concurrent move is **409**.

`WON` requires a `value` (sent with the move, or already on the deal); `LOST` requires a `lostReason`. Both stamp `closedAt`.

> **A sale deal on a property closes through its [sale](#sales).** Its compromis (`POST /deals/:id/compromis`) and its win (the acte, `POST /sales/:id/acte`) are not manual moves: `move` to `COMPROMIS` or `WON` is **422** naming the endpoint, and a pending sale holds the deal at `COMPROMIS` / `ACTE` (moving to `ACTE` — the notary booked — stays manual; `LOST` means cancelling the sale). **A `RENT` deal on a property is won by signing its [lease](#leases)** (`POST /deals/:id/lease`); `move` to `WON` is **422**. Holiday rentals, and deals with no property yet, keep the manual path, where `WON` changes the deal and nothing else. Once a sale exists, the deal's listing and property are fixed (**422**). Deal responses carry `sale` (`{ id, ref, status }` or `null`) and `lease` (`{ id, ref }` or `null`).

`PATCH` edits `listingId` (the property follows it), `propertyId`, `requestId`, `value`, `currency`, `expectedCloseAt`, `notes`, `assignedToId` while the deal is open (`null` clears any of them); a closed deal takes `notes` only (**422** otherwise). `clientId`, `transactionType` and `stage` are never patched. There is no `DELETE`.

Every move — and the opening — records `DEAL_STAGE_CHANGED` (`{ from, to }`, plus `value` on WON and `lostReason` on LOST) on the deal, the client, and its listing and property. Tasks, viewings and manual activities link to a deal with `dealId`.

**Filters.** `open=true` (not WON or LOST), `stage`, `assignedToId` (`me` / `none`), and the links. Sorts: `newest` (default), `oldest`, `expected` (soonest `expectedCloseAt` first, undated last), `value` (largest first).

### Pipeline

`GET /deals/pipeline`:

```json
{
  "period": { "from": "2026-10-01", "to": "2026-11-01" },
  "open": [ { "stage": "NEW", "count": 3, "values": [{ "currency": "MAD", "total": "2400000.00" }] }, … ],
  "won":  { "stage": "WON",  "count": 2, "values": [{ "currency": "MAD", "total": "1257500.00" }] },
  "lost": { "stage": "LOST", "count": 1, "values": [] }
}
```

Open deals are counted per stage as they stand now (a rentals-only pipeline, `?transactionType=RENT`, omits compromis and acte); `won` and `lost` count deals closed between `from` and `to` (all time when absent). Values are summed per currency over deals that carry one. Takes `assignedToId` (`me` for "my pipeline").

Permissions: `deal:read`, `deal:create`, `deal:update` — every role, since a manual `WON` writes nothing beyond the deal. Closing — the compromis, the acte, signing a lease — is **`deal:close`**, OWNER and MANAGER only.

Deal responses also carry **`liveOffer`** — `{ id, ref, from, status, amount, currency, validUntil }` or `null` — the [offer](#offers) on the table. A deal with a live offer cannot be re-aimed at another listing or property (**422**); moving it to `LOST` by hand withdraws its pending and accepted offers, to `WON` its pending one.

## Offers

```http
POST /deals/:id/offers           { amount, from?, currency?, financing?, conditions?, madeAt?, validUntil? } — offer:create
GET  /offers?dealId=&propertyId=&listingId=&clientId=&status=&live=&sort=&page=&limit=
GET  /offers/:id
POST /offers/:id/counter         { amount, financing?, conditions?, madeAt?, validUntil? } — offer:create
POST /offers/:id/accept          { note? } — offer:respond
POST /offers/:id/reject          { reason } — offer:respond
POST /offers/:id/withdraw        { reason } — offer:create
```

The negotiation of a **sale** deal: offre d'achat, contre-offre. Design: [OFFERS.md](OFFERS.md). Every action returns the offer it produced (`counter` returns the new counter-offer, **201**).

- **Making one** — `amount` (numeric string, above 0) is required; `from` is `CLIENT` (default — the buyer) or `OWNER` (the seller proposing first); `currency` defaults to the deal's; `financing` `CASH`/`LOAN`/`MIXED`; `madeAt` (`YYYY-MM-DD`, default today, not in the future); `validUntil` (the last day it can be accepted, on or after today and `madeAt`). Numbered **`OFR-2026-0001`** per agency and year. **422** on a rental deal, a closed deal, or once the compromis is signed. An offer on a deal at `NEW`/`QUALIFIED`/`VIEWING` moves it to `OFFER`.
- **One live offer per deal** (`PENDING` or `ACCEPTED`): another is **409** — answer or withdraw the pending one; withdraw the accepted one to reopen the price.
- **Counter** — a `PENDING` offer becomes `COUNTERED`; its counter, from the other side with `counterOf` naming it, is the new pending offer. Responses carry `counterOf` and `counter` (`{ id, ref, from, amount }`).
- **Accept** — a `PENDING` offer becomes `ACCEPTED` and the deal's `value` its amount. **409** while another buyer's open deal on the same property holds an accepted offer (named in `details`).
- **Reject** / **withdraw** — `reason` required. Withdraw takes a `PENDING` offer or an `ACCEPTED` one (the buyer backs out) — not once the compromis is signed (**422**: cancel the sale). Both idempotent.
- **Lapsing** — a pending offer past `validUntil` reads `isPastValidity: true`; accepting or countering it is **422** and it becomes `EXPIRED`; a new offer on its deal replaces it.
- An offer's terms are never edited; there is no `PATCH` or `DELETE`. Responses add `isLive` and `isPastValidity`, and carry the `deal` (`stage`, `clientId`, the client's `displayName`), `property` and `listing`.

**With the compromis:** `POST /deals/:id/compromis` is **422** while an offer is pending, and takes its `price` (and currency) from the accepted offer when none is sent. Cancelling the sale withdraws the accepted offer.

**Filters.** `live=true` (PENDING or ACCEPTED), `status`, `clientId` (the deal's client), and the links. Sorts: `newest` (default), `oldest`, `amount` (highest first).

Timeline events on the deal, buyer, property and listing: `OFFER_MADE` (offers and counters), `OFFER_ACCEPTED`, `OFFER_REJECTED`, `OFFER_WITHDRAWN`, `OFFER_EXPIRED` — metadata `offerId`, `ref`, `from`, `amount`, `currency`, `counterOfId`. The deal's `DEAL_STAGE_CHANGED` names the `offerId` when an offer moved it.

Permissions: `offer:read`, `offer:create`, `offer:respond` — every role: the decision is the owner's, the agent records it.

## Sales

```http
POST  /deals/:id/compromis        open the sale — deal:close
GET   /sales?status=&propertyId=&clientId=&from=&to=&sort=&page=&limit=
GET   /sales/summary?from=&to=
GET   /sales/:id
PATCH /sales/:id                  while COMPROMIS — deal:close
POST  /sales/:id/acte             { acteAt, deedRef?, notaryName?, notaryCity?, price? } — deal:close
POST  /sales/:id/cancel           { reason, depositOutcome? } — deal:close
```

A deal closed into a property changing hands, in the two Moroccan steps. Design: [SALES.md](SALES.md).

**Compromis** — body: `price` (agreed — absent, the deal's [accepted offer](#offers)'s; **422** with none), `compromisAt` (`YYYY-MM-DD`); optional `currency`, `expectedActeAt`, `depositAmount` (the avance) and `depositPaidAt`, `notaryName`, `notaryCity`, `notes`, `buyers`, `commissions`. The deal must be a `SALE` deal on a property, at `OFFER` (or `COMPROMIS`), with no sale yet and no offer pending (**422** listing every reason).
- **Sellers** are the property's current owners — never sent; none on record is **422** ("record the owner first").
- **`buyers`** `[{ clientId, share? }]` — absent: the deal's client at 100%. Co-buyers give every share and sum to exactly 100; the deal's client is always one of them; a seller cannot buy.
- **`commissions`** `[{ side, amount, notes? }]` — absent: the mandate's fee rules priced at the **sale** price (`MANDATOR` = paid by the seller, `COUNTERPARTY` = by the buyer). One line per side. Each line is returned as `{ id, side, amount, currency, notes, earnedAt, invoicedAt, paidAt }` — the [commission ledger](#commissions) marks it invoiced and paid.
- **One pending sale per property:** a second compromis is **409**.
- The deal moves to `COMPROMIS` at the agreed price; its listing goes `ACTIVE` → `UNDER_OFFER`. Numbered **`VTE-2026-0001`**, per agency and year.

**Acte** — one transaction: the sale `COMPLETED` (at `price` if sent, else the agreed one); each **seller's ownership ends** on `acteAt`, each **buyer's begins** (`share`, `acquisitionPrice` = their share of the price, the first buyer primary); the deal `WON`; the listing `SOLD` and the property's other live listings `WITHDRAWN`; its ACTIVE **sale mandate `FULFILLED`**, any other ACTIVE mandate `TERMINATED` ("Property sold (VTE-…)"); the commission lines stamped `earnedAt`. **409** if the ownership moved since the compromis (a seller gone, an owner added — named in `details`), and nothing changes. `acteAt` is not before `compromisAt` (**422**). Idempotent once completed.

**Cancel** — `reason` required; `depositOutcome` (`REFUNDED` / `RETAINED`) required when a deposit was paid. The deal goes `LOST` with the reason, the listing back to `ACTIVE`. A completed sale cannot be cancelled (**422**).

A sale carries its `parties` (`role` `SELLER`/`BUYER`, `share`, the client), `commissions`, and the `property`, `deal` (`stage`) and `mandate` (`ref`) it closes. `GET /sales/summary` — completed sales between `from` and `to` on their acte date (`count`, `volume`, earned `commissions` per currency, and of those `commissionsPaid` and `commissionsOutstanding`) and what is `pending` now. Sales and leases together: [`GET /commissions/summary`](#commissions).

Timeline events: `SALE_COMPROMIS`, `SALE_COMPLETED`, `SALE_CANCELLED` on the sale, deal, property, listing and buyer; `OWNERSHIP_CHANGED` per holding at the acte (so every seller and co-buyer hears of it); the deal's `DEAL_STAGE_CHANGED`, the listings' `LISTING_STATUS_CHANGED` ("property sold"), the mandates' `MANDATE_ENDED`. Manual activities link with `saleId`.

Permissions: **`deal:close`** — OWNER, MANAGER; `sale:read` — every role.

## Leases

```http
POST   /deals/:id/lease                    sign the lease — deal:close
GET    /leases?propertyId=&clientId=&status=&endingBefore=&from=&to=&sort=&page=&limit=
GET    /leases/:id
PATCH  /leases/:id                         its terms — lease:update
POST   /leases/:id/notice                  { givenBy, givenAt, moveOutAt, relist? } — lease:update
DELETE /leases/:id/notice                  withdraw it — lease:update
POST   /leases/:id/guarantors              { clientId } — lease:update
DELETE /leases/:id/guarantors/:clientId    — lease:update
POST   /leases/:id/end                     { endedAt, reason, notes?, relist? } — lease:terminate
POST   /leases/:id/renewal                 { signedAt, startDate?, durationMonths?, monthlyRent?, tacitRenewal?, noticeMonths?, notes? } — lease:terminate
POST   /leases/:id/rent-changes            { newRent, effectiveAt, reason? } — lease:terminate
POST   /leases/:id/deposit-return          { returnedAt, retained?, reason? } — lease:terminate
```

A rental deal closed into a property let, then lived through: notice, end, renewal, the caution's return. Design: [LEASES.md](LEASES.md) (signing), [RENTALS.md](RENTALS.md) (its life and the calendar). Every step answers with the lease (`renewal` with the **new** one, 201).

**Sign** — body: `monthlyRent` (agreed), `signedAt` (`YYYY-MM-DD`); optional `currency`, `depositAmount` (the caution), `monthlyCharges` (absent: included in the rent), `startDate` (absent: `signedAt`), `durationMonths` (1–120; `null`: open-ended), `tacitRenewal`, `noticeMonths` (0–12), `tenants`, `guarantors` (client ids — never a tenant or landlord), `commissions`, `notes`. The lease takes the property's [calendar](#occupancies) from `startDate` to its term: dates already held — another lease, the owner's stay, works — are **409** with `details.conflicts`. The deal must be a `RENT` deal on a property, at `OFFER`, with no lease yet (**422** listing every reason; a `SALE` deal closes through its [sale](#sales), a `DAILY_RENT` deal is still won by hand). **Left out, `durationMonths`, `noticeMonths`, `depositAmount` and `tacitRenewal` take the agency's [lease defaults](#agency-defaults)** — 12 months, 1 month's notice, 2 months' rent as caution, tacit renewal, unless it changed them. Send `null` for an open-ended lease, no notice or no caution.
- **Landlords** are the property's current owners — never sent; none on record is **422** ("record the owner first").
- **`tenants`** `[clientId, …]` — absent: the deal's client. The deal's client is always one of them; an owner cannot rent.
- **`commissions`** `[{ side, amount, notes? }]` — absent: the ACTIVE rental mandate's fee rules priced at the **agreed monthly rent** (`MANDATOR` = paid by the landlord, `COUNTERPARTY` = by the tenant). One line per side. **Earned at once**: the lease is signed when it is recorded.
- One transaction: the lease is numbered **`LOC-2026-0001`**, per agency and year; the deal goes `WON` at the monthly rent; the listing `ACTIVE`/`UNDER_OFFER` → `RENTED`; the ACTIVE rental mandate (the exclusive one, else the latest signed) `FULFILLED`, any other ACTIVE rental mandate `TERMINATED` ("Property let (LOC-…)"); its `LEASE` occupancy is written. Ownership does not move. Two signings racing on one deal: **409**.
- `status` is `UPCOMING` when it starts after today, else `ACTIVE`; `endDate` is the hand-back day, `startDate` + `durationMonths` (null: open-ended).

**Its life** — `status` `UPCOMING` → `ACTIVE` (the daily sweep, on the start day) → `NOTICE_GIVEN` → `ENDED`. Each step re-checks the status in the same statement (**409** when it moved meanwhile) and **422** lists why a step does not apply.
- **Notice** — `givenBy` `LANDLORD`/`TENANT`, `givenAt`, `moveOutAt` (after the start, not before the notice). On an `ACTIVE` or `UPCOMING` lease; the calendar ends on `moveOutAt` (**409** if moving it later collides). `DELETE` withdraws it: the term comes back.
- **End** — `endedAt` (the keys back, not before the start), `reason` `TERM` `NOTICE` `MUTUAL_AGREEMENT` `EVICTION` `OTHER` (`RENEWED` is the renewal's own). The calendar ends that day; a lease ended on its first day leaves the calendar.
- **`relist: true`** (notice, end) — the property's live rental listing is dated `availableFrom` the move-out; with none, a `DRAFT` `RENT` listing is created at the current rent and caution, to publish as any listing.
- **Renewal** — on an `ACTIVE` or `NOTICE_GIVEN` lease, once (**422** after, **409** racing): a new `LOC` lease with `renewedFromId`, no deal and no commission, the same parties and caution, starting at `startDate` (absent: the move-out, else the term; required for an open-ended lease); absent fields carry over. The old lease is `ENDED` with `RENEWED` that day.
- **Rent revision** — `newRent` (≠ the current), `effectiveAt` (not before the start). `monthlyRent` becomes it; `rentChanges` keeps `{ effectiveAt, previousRent, newRent, reason }`.
- **Caution** — once the lease has `ENDED`, once: `returnedAt` (not before the end), `retained` (default 0, at most `depositAmount`, a `reason` when more than 0).
- **Terms** (`PATCH`) — `endDate` (`null`: open-ended; moves the calendar; `UPCOMING`/`ACTIVE` only), `tacitRenewal`, `noticeMonths`, `monthlyCharges`, `notes`.
- **Filters** — `status` (comma-separated), `endingBefore` (running leases handed back before that day: the move-out after notice, else the term). Sorts: `newest` (default), `oldest`, `signed`, `ending`.

A lease carries its `status`, term and notice fields, its [gestion](#gestion-locative) billing (`managedUnitId`, `billingMode`, `billingFrequency`, `dueTiming`, `dueDay`, `graceDays`; a renewal keeps them), `endedAt`/`endReason`/`endNotes`, the caution's `depositReturnedAt`/`depositRetained`/`depositRetainedReason`, its `parties` (`role` `LANDLORD`/`TENANT`/`GUARANTOR`, the client), `commissions`, `rentChanges`, `occupancy` (`{ id, status, startDate, endDate }`), `renewedFrom` and `renewal` (`{ id, ref }`), and the `property`, `deal` (`stage`; null on a renewal) and `mandate` (`ref`) it closes.

Timeline events: `LEASE_SIGNED` (`{ leaseId, ref, monthlyRent, signedAt }`) on the deal, property, listing and the deal's client; the deal's `DEAL_STAGE_CHANGED` (with `leaseId`), the listing's `LISTING_STATUS_CHANGED` ("property let"), the mandates' `MANDATE_ENDED`. Then `LEASE_NOTICE_GIVEN` (`{ by, givenAt, moveOutAt }`), `LEASE_NOTICE_WITHDRAWN`, `LEASE_ENDED` (`{ endedAt, reason }`), `LEASE_RENEWED` (`{ tacit, renewalId, endDate }`), `LEASE_RENT_CHANGED` (`{ from, to, effectiveAt }`) on the property, listing and first tenant, each with `{ leaseId, ref }`. An activity has no `leaseId` link: its metadata names it.

**Document** — `POST /leases/:id/document` `{ locale? }` prints the bail (`LEASE_CONTRACT`), numbered with the lease's ref.

Permissions: **`deal:close`** — OWNER, MANAGER; **`lease:terminate`** (end, renewal, rent, caution) — OWNER, MANAGER; `lease:update` (notice, terms, guarantors, the bail) and `lease:read` — every role.

## Quick close

```http
POST /properties/:id/quick-sale    { clientId, price, acteAt, compromisAt?, … } — deal:create + deal:close
POST /properties/:id/quick-lease   { clientId, …the lease, gestion? } — deal:create + deal:close
```

A sale or a lease recorded from the property page, for a client who never went through the pipeline. Design: [QUICK-CLOSE.md](QUICK-CLOSE.md). It is one transaction: the deal is opened straight at `OFFER` (one `DEAL_STAGE_CHANGED` row, `metadata.quickClose: true`), then closed by the long way's own steps, so a refusal at any step leaves nothing behind, not even the deal.

- **quick-sale** — the [compromis and the acte](#sales) at one `price`; `compromisAt` defaults to `acteAt`. Optional `currency`, `depositAmount`, `depositPaidAt`, `notaryName`, `notaryCity`, `deedRef`, `buyers`, `commissions`, `notes`. Answers with the sale, `COMPLETED` (201).
- **quick-lease** — the [lease](#leases) body (`monthlyRent`, `signedAt`, …). Optional `gestion`: the [managed unit](#gestion-locative)'s terms (`feeRate`, …, no `propertyId`), which also takes the property into gestion. This needs `management:manage` (otherwise **403**) and the `RENTAL_MANAGEMENT` plan feature. Sending `gestion` for a property that is already managed is **409**; leave it out, and the lease joins the existing unit on its own. Answers with the lease (201).
- **Refused first:** no current owner on record, the client owns the property, an unknown client, an archived property (all **422**); the client already has an open deal on the property (**409**, `details.dealId`, so continue that deal instead).

## Occupancies

```http
GET    /properties/:propertyId/calendar?from=&to=&includeCancelled=
POST   /properties/:propertyId/occupancies           { kind, startDate, endDate, label?, notes? } — occupancy:write
GET    /properties/:propertyId/occupancies/:id
PATCH  /properties/:propertyId/occupancies/:id       { startDate?, endDate?, label?, notes? } — occupancy:write
DELETE /properties/:propertyId/occupancies/:id       cancel it — occupancy:write
GET    /occupancies?from=&to=&propertyId=&kind=&city=&includeCancelled=
GET    /availability?from=&to=&transactionType=&city=&page=&limit=
```

The property's calendar: one occupancy per period it cannot be let. Design: [RENTALS.md](RENTALS.md). Plan feature `LEASES`.

- **Dates are days, half-open**: `startDate` is the first day taken, `endDate` the day it is free again (check-out, hand-back), so back-to-back periods do not overlap; `endDate` null is open-ended (a lease with no term). `from`/`to` windows the same way and spans at most 400 days.
- `kind`: `LEASE` (written by its [lease](#leases), never by hand: editing or cancelling one is **422**), `OWNER_USE` and `BLOCK` (by hand), `STAY` and `EXTERNAL` (later phases). `status`: `CONFIRMED`, `TENTATIVE`, `CANCELLED` (kept, frees the dates).
- **No two non-cancelled periods of a property overlap** (an `EXCLUDE` constraint): an overlapping write is **409** with `details.conflicts` `[{ occupancyId, kind, startDate, endDate, leaseRef }]`; two writes racing, one wins.
- **Block** — `kind` `OWNER_USE` or `BLOCK`, `endDate` required and after `startDate` (**422**). `DELETE` cancels it.
- **Calendar** — `{ propertyId, from, to, occupancies, free: [{ startDate, endDate }] }`: the periods touching the window and the gaps between them.
- **Planning** (`/occupancies`) — every period touching the window, whole (the window bounds it), with `property` and, on a lease's, `lease` (`{ id, ref, status, parties: [tenant] }`). `kind` comma-separated.
- **Availability** — properties (`ACTIVE`) with a live (`ACTIVE`/`UNDER_OFFER`) listing of `transactionType` `RENT` or `DAILY_RENT` and no period touching the window, with those listings; paginated.

- A `STAY` or `HOLD` period belongs to its [reservation](#reservations) (`reservation: { id, ref, status, channel, client }` on the row); `details.conflicts` names it as `reservationRef`.

Permissions: `occupancy:read`, `occupancy:write` — every role.

## External calendars

```http
GET    /properties/:propertyId/calendars
POST   /properties/:propertyId/calendars                  { channel, name?, importUrl? } — calendar:manage
GET    /properties/:propertyId/calendars/:calendarId
PATCH  /properties/:propertyId/calendars/:calendarId      { name?, importUrl?, active? } — calendar:manage
DELETE /properties/:propertyId/calendars/:calendarId      — calendar:manage
POST   /properties/:propertyId/calendars/:calendarId/sync — occupancy:write
GET    /public/calendars/:token/calendar.ics              no session, no key: the token opens it
```

A property's link with another platform's calendar. Design: [RENTALS.md](RENTALS.md#ical-sync-phase-c). Plan feature `LEASES`.

- A calendar carries `channel`, `name`, `importUrl`, `active`, `lastSyncedAt`, `lastSyncError`, `lastEventCount`, and **`exportUrl`** / `exportPath` — the feed to give the platform.
- **`importUrl`** — http(s), never a private address (**422** naming why). Without it the calendar is export only (`sync` → **422**).
- **Sync** → `{ events, created, updated, cancelled, conflicts, error, calendar }`. Events become `EXTERNAL` [occupancies](#occupancies) (with `externalCalendar: { id, channel, name }`); one over dates already taken is counted in `conflicts`, not written, and told to the office (`CALENDAR_CONFLICT`). A feed that cannot be read sets `error` and `lastSyncError` (`CALENDAR_SYNC_FAILED`). Also every 30 minutes by itself.
- **The feed** — `text/calendar`, all-day busy periods from 30 days back to 24 months ahead, except what this calendar imported; **404** on an unknown token or an inactive calendar.
- `DELETE` frees every date the calendar blocked.

Permissions: `occupancy:read` (read), `occupancy:write` (sync) — every role; **`calendar:manage`** — OWNER, MANAGER.

## Inspections

```http
GET    /inspections?propertyId=&leaseId=&reservationId=&kind=&status=&sort=&page=&limit=
POST   /inspections                       — inspection:write
GET    /inspections/:id
PATCH  /inspections/:id                   — inspection:write (DRAFT)
POST   /inspections/:id/complete          — inspection:write
POST   /inspections/:id/document          { locale? } — inspection:write (COMPLETED)
POST   /inspections/:id/photos            multipart `file` (+ `room`, `caption`) — inspection:write (DRAFT)
GET    /inspections/:id/photos/:photoId
DELETE /inspections/:id/photos/:photoId   — inspection:write (DRAFT)
```

États des lieux. Design: [RENTALS.md](RENTALS.md#état-des-lieux-phase-c). Plan feature `LEASES`.

- **Create** — `kind` (`ENTRY`/`EXIT`) and exactly one of `leaseId` / `reservationId` (**422** otherwise; a long-term hold, or a cancelled, expired, no-show or converted stay, **422**; an exit of an option **422**). One of each kind per lease or stay (**409**). Optional: `performedAt` (default now), `performedById` (default you), `rooms`, `electricityReading`, `waterReading`, `gasReading`, `keysCount`, `notes`. Numbered `EDL-2026-0001`. An `EXIT` sent without `rooms` starts from its entry's.
- **`rooms`** — `[{ name, items: [{ label, condition, notes? }] }]`, `condition` one of `NEW` `GOOD` `FAIR` `POOR` `DAMAGED`; replaced whole on `PATCH`; a room twice, or an item twice in a room, **422**.
- **Complete** — `DRAFT` → `COMPLETED` (at least one room), final: editing it or its photos is **422**.
- An exit carries `entry` (`{ id, ref, status }`) and **`deteriorations`** — `[{ room, item, entry, exit, notes }]`, the items worse than at the entry.
- **Photos** — one JPEG, PNG or HEIC per call, at most 15 MB and 80 per inspection; streamed back with `Cache-Control: private, no-store`, never linked.

Permissions: `inspection:read`, `inspection:write` — every role.

## Reservations

```http
GET    /reservations?status=&transactionType=&channel=&propertyId=&listingId=&clientId=&assignedToId=&from=&to=&arrivingOn=&departingOn=&sort=&page=&limit=
POST   /reservations                      — reservation:create
GET    /reservations/:id
PATCH  /reservations/:id                  — reservation:update
POST   /reservations/:id/confirm          — reservation:update
POST   /reservations/:id/check-in         { at? } — reservation:update
POST   /reservations/:id/check-out        { at? } — reservation:update
POST   /reservations/:id/cancel           { by, reason } — reservation:update
POST   /reservations/:id/no-show          — reservation:update
PUT    /reservations/:id/guests           { guests: [...] } — reservation:update
POST   /reservations/:id/payments         { advancePaidAt?, balancePaidAt?, depositCollectedAt? } — reservation:settle
POST   /reservations/:id/deposit-return   { refundedAt, retained?, reason? } — reservation:settle

GET    /listings/:id/quote?from=&to=&adults=&children=
GET    /listings/:id/seasons
POST   /listings/:id/seasons              { startDate, endDate, nightlyRate, minNights?, label? } — listing:update
PATCH  /listings/:id/seasons/:seasonId    — listing:update
DELETE /listings/:id/seasons/:seasonId    — listing:update
```

A short stay (`DAILY_RENT`) from option to check-out, or a long-term letting held (`RENT`) until its lease is signed. Design: [RENTALS.md](RENTALS.md#reservations-phase-b). Plan feature `LEASES`. Every step answers with the reservation; each re-checks the status in the same statement (**409** when it moved meanwhile), **422** lists why a step does not apply.

**Create** — `clientId` (the guest, or the future tenant), `startDate` (first night, or move-in) and either `listingId` (its property and type follow) or `propertyId` + `transactionType` (`RENT`/`DAILY_RENT`). Optional: `endDate` (the check-out day — required on a stay; absent on a hold: open-ended), `adults` (default 1), `children` (0), `dealId` (a `RENT` deal on that property), `contactMessageId`, `assignedToId` (default: the listing's agent, else you), `channel` (`DIRECT` `WEBSITE` `AIRBNB` `BOOKING` `AVITO` `OTHER`; default `DIRECT`, `WEBSITE` with a message), `channelRef`, `expectedArrivalTime` (`HH:MM`), `confirm` (taken `CONFIRMED` at once), `optionHours` (1–720, default 48), `guests`, `notes`, and money: `currency`, `accommodationAmount`, `cleaningFee`, `extraFees`, `channelCommission`, `monthlyRent`, `advanceAmount`, `securityDeposit`. `channelCommission` (what the platform keeps), left out, is the agency's [rate for the channel](#agency-defaults) on `totalAmount` — Airbnb 3 %, Booking.com 15 % unless changed. There is none when the channel has no rate or the stay has no total, and `null` asks for none. It is set at creation only: re-pricing a stay later does not recompute it.
- A stay on a listing is **priced from it** — nights at its rate or its seasons', its `cleaningFee` — and must meet its minimum stay and `maxGuests` (**422**); `accommodationAmount` replaces the pricing and its minimum. `totalAmount` = accommodation + cleaning + extras.
- Taken dates: **409** with `details.conflicts` (`kind`, dates, `leaseRef` / `reservationRef`).
- It owns a calendar period: `STAY` or `HOLD`, `TENTATIVE` while an `OPTION`, `CONFIRMED` after.

**Confirm** — `OPTION` → `CONFIRMED`. A stay needs the property's ACTIVE `DAILY_RENT` [mandate](#mandates) (the management mandate; **422** without): the reservation records `mandate`, `agencyFeeRate` (its `MANDATOR` `RATE` fee) and `agencyFeeAmount` (that rate on the accommodation).

**Check-in** (stays; not before the arrival day) and **check-out** (`at`, default now): leaving before the check-out day frees the nights left — on the arrival day itself, the whole period. **No-show** (stays, `CONFIRMED`, from the arrival day): the nights from today are freed. **Cancel** (`OPTION`/`CONFIRMED`): `by` `GUEST` `OWNER` `AGENCY` and a `reason`; the dates are free.

**Edit** (`PATCH`, `OPTION`/`CONFIRMED`): dates (moved on the calendar, **409** if taken; a stay re-priced unless `accommodationAmount` is sent), party, `expectedArrivalTime`, `channelRef`, `assignedToId`, `optionExpiresAt` (an option's), the money fields, `notes`.

**Payments** — each date `YYYY-MM-DD` or `null` to clear; an advance or caution the reservation never asked for is **422**. **Caution** — once, `retained` at most `securityDeposit`, a `reason` when more than 0.

**A hold** (`RENT`) has no check-in, check-out or no-show. Signing the lease for its deal (or its client, naming no deal) **converts** it: `CONVERTED`, `lease` set, its period replaced by the lease's.

**Filters** — `status` (comma-separated), `from`/`to` (touching the window), `arrivingOn`, `departingOn`. Sorts: `arrival` (default), `latestArrival`, `newest`, `oldest`.

A reservation carries its terms, money, `status` dates, `property`, `client` (`displayName`, `phone`, `email`), `mandate`, `lease`, `guests` and `occupancy`.

**Cleaning** — a stay confirmed (or taken confirmed) plans a [task](#tasks) "Ménage — RES-…" due its check-out day at the listing's `checkOutTime` (12:00 without one), to its agent, with `reservationId`; moved with the check-out, brought forward by an early check-out, cancelled with the stay.

**Document** — `POST /reservations/:id/document` `{ locale? }` prints the booking confirmation (`RESERVATION_CONFIRMATION`) — not for a cancelled, expired, no-show or converted reservation (**422**).

**Quote** (`DAILY_RENT` listings) — `{ listingId, from, to, available, bookable, problems, nights, minNights, currency, lines: [{ startDate, endDate, nights, nightlyRate, amount, label }], accommodationAmount, cleaningFee, touristTax, totalAmount, conflicts }`. `touristTax` is the agency's `touristTaxPerNight` × `adults` (default 1) × nights, as a stay would record it, for a listing priced in the agency's currency (`"0.00"` otherwise or without a rate); it is in `totalAmount`. **Seasons** — a nightly rate (and an optional longer minimum for arrivals) over days, half-open; a listing's never overlap (**409**). On another listing type: **422**.

Timeline events, on the property, listing and client, with `{ reservationId, ref }`: `RESERVATION_CREATED`, `_CONFIRMED`, `_CHECKED_IN`, `_CHECKED_OUT` (`early`, `leftOn`), `_CANCELLED` (`by`, `reason`), `_NO_SHOW`, `_EXPIRED`, `_CONVERTED` (`leaseId`, `leaseRef`).

Permissions: `reservation:read`, `reservation:create`, `reservation:update` — every role; **`reservation:settle`** — OWNER, MANAGER. Seasons: `listing:update`.

A checked-out stay of a managed property is settled with its owner on the [owner statement](#gestion-locative).

## Stay reports

```http
GET /reports/stays?from=&to=&propertyId=          — reservation:settle
GET /reports/tourist-tax?month=YYYY-MM            — reservation:settle
GET /reports/tourist-tax/export.csv?month=YYYY-MM — reservation:settle
```

Short-stay figures for the office. Design: [RENTALS.md](RENTALS.md#reports). Plan feature `LEASES`. An AGENT gets **403**: these are money figures.

**Stays** — over `[from, to)` (at most 366 days; backwards or longer **422**), for the properties let by the night: under a `DAILY_RENT` management mandate that ran then, or with a stay there (`propertyId` keeps one). It returns `{ from, to, currency, totals, properties, channels, months, otherCurrencyStays }`. `totals`, each property (with `propertyRef`, `title`, `city`) and each month give:
- `nights`, `blockedNights` (`OWNER_USE`, `BLOCK`, a lease or a hold), `availableNights`
- `bookedNights`: stays `CONFIRMED`, `CHECKED_IN` or `CHECKED_OUT`, by their dates
- `externalNights`: busy on an imported calendar, amount unknown
- `occupancyRate`: (booked + external) / available, in %
- `arrivals`
- `revenue` (the accommodation), `cleaningFees`, `agencyFees`, `channelCommission`
- `adr` = revenue / booked nights, `revpar` = revenue / available nights (`null` when the divisor is 0)

A stay's money is spread evenly over its nights, so a stay across the window's edge counts for its nights inside. `channels` gives `arrivals`, `bookedNights`, `externalNights`, `revenue` and `channelCommission` per channel; an imported calendar's nights count under its channel. Stays priced in another currency than the agency's are left out and counted in `otherCurrencyStays`.

**Taxe de séjour** — the stays checked out in `month` (the same basis as the owner statement): `{ month, stays: [{ reservationId, ref, propertyRef, title, city, startDate, endDate, nights, adults, children, guests, touristTax, currency }], byCity: [{ city, currency, stays, nights, adultNights, amount }] }`. `guests` counts the guests whose papers were recorded. **`export.csv`** — one row per stay, French headers, UTF-8 with a BOM for Excel.

## Gestion locative

```http
GET    /managed-units?status=&propertyId=&sort=&page=&limit=
POST   /managed-units                                  — management:manage
GET    /managed-units/:id
PATCH  /managed-units/:id                              — management:manage
POST   /managed-units/:id/end                          { endDate?, reason? } — management:manage
GET    /managed-units/:id/charges
POST   /managed-units/:id/charges                      — management:manage
PATCH  /managed-units/:id/charges/:chargeId            — management:manage
DELETE /managed-units/:id/charges/:chargeId            — management:manage
POST   /managed-units/:id/statements/:month            compute the owner statement (YYYY-MM) — management:manage
GET    /properties/:propertyId/managed-unit

GET    /managed-units/:id/utilities
POST   /managed-units/:id/utilities                    — management:manage
PATCH  /utility-contracts/:id                          — management:manage
DELETE /utility-contracts/:id                          only without bills — management:manage
GET    /utility-contracts/missing?month=               default last month
POST   /utility-contracts/:id/bills                    — rent:collect
GET    /utility-bills?contractId=&managedUnitId=&month=&unpaid=true&pending=overflow&sort=&page=&limit=
GET    /utility-bills/:id
PATCH  /utility-bills/:id                              — rent:collect
DELETE /utility-bills/:id                              — rent:collect
POST   /utility-bills/:id/paid                         { paidAt?, paidBy?, paymentRef? } — rent:collect

GET    /leases/:leaseId/billing
PATCH  /leases/:leaseId/billing                        { managedUnitId?, billingMode?, billingFrequency?, dueTiming?, dueDay?, graceDays? } — management:manage
GET    /leases/:leaseId/schedule?months=               the échéancier, projected (`months`: how many periods)

GET    /rent-calls?status=&overdue=&leaseId=&managedUnitId=&propertyId=&tenantId=&month=&sort=&page=&limit=
GET    /rent-calls/:id
POST   /rent-calls/:id/payments                        { amount, paidAt?, method?, reference?, bank?, notes? } — rent:collect
POST   /rent-calls/:id/follow-ups                      { kind, days?, promisedFor?, note? } — rent:collect
POST   /rent-calls/:id/lines                           { label, amount } — rent:void
POST   /rent-calls/:id/cancel                          { reason } — rent:void
POST   /rent-calls/:id/document                        { locale? } the avis d'échéance — rent:collect
POST   /rent-calls/:id/receipt                         { locale? } the quittance — rent:collect
POST   /rent-payments/:id/void                         { reason } — rent:void

GET    /owner-statements?month=&managedUnitId=&status=&sort=&page=&limit=
GET    /owner-statements/:id
POST   /owner-statements/:id/issue                     — owner-payout:settle
POST   /owner-statements/:id/document                  { locale? } the relevé de gérance
POST   /owner-payouts/:id/paid                         { paidAt?, method?, reference? } — owner-payout:settle

GET    /management/summary?month=
```

The agency between the owner and the tenant: it calls the rent each month, collects it, follows up who is late, takes its fee and pays the owners the rest. Design: [MANAGEMENT.md](MANAGEMENT.md). Plan feature **`RENTAL_MANAGEMENT`**. Money is numeric strings; days `YYYY-MM-DD` on the agency's calendar.

**Managed unit** — taking a property into gestion. `POST` body: `propertyId`, `feeRate` (% of the rent **collected**); optional `mandateId` (a signed `RENT` mandate on that property), `startDate` (default today: rent is called for periods starting on or after it), `feeVatRate` (% on the fee), `feeOnCharges` (the fee also on charges collected), `payoutDay`, `ownerPaymentMethod`, `ownerBankDetails`, `notes`. Numbered per agency for its whole life: **`G0001`** (`code`; `number` 1). One `ACTIVE` unit per property (**409**). Opening it **adopts the property's running leases**; a lease signed or renewed later on that property is billed under it too. `end` stops it: calls for periods from `endDate` on that nothing was paid on are cancelled. A unit carries its `property`, `mandate` and running `leases` (with their billing terms and tenants).

**Recurring charges** — `{ label, category (ExpenseCategory), amount, frequency (MONTHLY QUARTERLY YEARLY), responsible (TENANT OWNER AGENCY), startsOn?, endsOn?, notes? }`; `startsOn` defaults to the unit's start; quarterly and yearly recur from its month. **`TENANT`** — a `CHARGE` line on the rent call of each month it falls in (monthly ones prorated with a short period); **`OWNER`** — deducted on the owner statement of that month; **`AGENCY`** — the agency's own cost, counted in the summary only. A one-off [expense](#property-expenses) with `chargedTo` `TENANT` is rebilled on the tenant's next call (once), `OWNER` deducted on the next statement (once).

**Utilities** — internet, eau/électricité… whose bills vary month to month. A **contract** `{ kind (INTERNET WATER_ELECTRICITY WATER ELECTRICITY GAS OTHER), provider, contractRef, accountRef?, meterRef?, holderName?, bearer (TENANT OWNER AGENCY), monthlyCap?, startsOn?, endsOn?, notes? }`, unique per unit, kind and `contractRef` (**409**). **`TENANT`** — the tenant's own contract: its bills are logged as proof, nothing is billed. **`OWNER`** — the agency pays the provider from the owner's account: a bill paid by the agency is **deducted whole** on the owner statement of the month it was paid in (`OWNER_UTILITY`, once). With **`monthlyCap`** (OWNER only, > 0, else **422**) it is *included in the rent up to the cap*: what a bill goes over (`overflow` = amount − cap × `months`) is billed to the tenant as a `UTILITY_OVERFLOW` line, and comes back to the owner when the tenant pays — the owner's net cost is the cap. **`AGENCY`** — the agency's own cost, in the summary. New terms apply to bills entered from then on; a contract with bills is ended (`endsOn`), not deleted (**409**).

A **bill** — `{ month (YYYY-MM, consumed), amount, months? (1–12, a bimonthly bill 2), billRef?, issuedOn?, dueDate?, previousReading?, currentReading?, notes? }`, one per contract and month (**409**); a meter going backwards **422**. It carries `overflow`, `leaseId` (the lease in force that month: its tenant owes the overflow), `overflowStatus` (`NONE` `PENDING` `BILLED`), `rentCallLine` (the call it is on), `statementLine`, `label`, `unit`, `paidAt`, `paidBy`, `paymentRef`. The overflow goes on the lease's **first call nothing was paid on yet** starting after the bill's months; with none, on the next call the schedule writes (`?pending=overflow` lists those waiting — a lease that ended has no next call: bill it by hand). **Correcting** or deleting a bill takes its line off that call (and its deduction off a draft statement, recomputed) and places it again; **409** once the call took a payment or the statement was issued. **Paid** — `paidBy` defaults to `AGENCY` (`TENANT` on a tenant's contract); `paidAt` default today; twice **409**. `missing` lists the active contracts paid for the owner or the agency with no bill for the month. The daily schedule sends `UTILITY_BILL_DUE` for a bill the agency pays, unpaid, due within 3 days or past.

**Billing a lease** — only a managed lease (`managedUnitId`) is called. `billingMode`: **`FIRST_OF_MONTH`** (default) — a lease starting on the 5th is billed the 5th to the 1st **prorated** (rent × days ÷ days in that month), then calendar months; **`ANNIVERSARY`** — the 5th to the 5th, clamped in short months (the 31st → the 28th → the 31st). `dueDay` (1–31; 31 = the last day; null = each period's first day) is the **échéance**: that day of the period's month, never before the period starts. `graceDays` (0–60) delays "late". **`billingFrequency`** — `MONTHLY` (default), `QUARTERLY`, `FOUR_MONTHLY`, `HALF_YEARLY`, `YEARLY`: each period covers that many months, counted from the start (under `FIRST_OF_MONTH`, after the one-month stub to the 1st); one call per period for that many months of rent and charges. **`dueTiming`** — `IN_ADVANCE` (default, terme à échoir: the `dueDay` of the month the period starts in) or `IN_ARREARS` (terme échu: the `dueDay` of the month after the period ends, on the day after its last at the earliest) — as public bodies often pay. The mode and the frequency cannot change once calls exist (**422**); a new `dueDay` or `dueTiming` re-dates the calls nothing was paid on and never extended. The last period stops at the hand-back day (the end, else the move-out after notice, else the term — none for a tacit lease nobody gave notice on) and is prorated: the months it still covers in full, the month it stops in by its days. `schedule` projects the first `months` periods (default 12, at most 36) at today's terms, with the call already written for each.

**Rent calls** (échéances) — written by the daily schedule for every period starting within 10 days, catching up from the gestion's start, once per period: ref **`G0001-YYYYMM`** (the month the period starts in; a second call of the unit that month `-2`). Lines: `RENT` (the rent in force on the period's first day), `CHARGES` (the lease's `monthlyCharges`), `CHARGE`, `EXPENSE_REBILL`, `UTILITY_OVERFLOW`, `ADJUSTMENT`. A call carries `periodStart`, `periodEnd` (the day after; half-open), `prorated`, `totalDue`, `paidAmount`, **`balance`**, `currency`, `dueDate`, `originalDueDate`, `extendedDays`, `status` (`DUE` `PARTIAL` `PAID` `CANCELLED`), `paidAt`, **`overdue`** and `daysLate` (read off the due date and the lease's grace — not a status), its `lines`, `payments`, `followUps`, the `lease` (with its tenants and property) and `managedUnit`. Notice, its withdrawal, the end and a renewal rewrite the calls nothing was paid on: cut and prorated at the new end, cancelled past it, a full period again when withdrawn. `?overdue=true` lists only late calls; `month=YYYY-MM` by period start; sorts `due` (default), `due_desc`, `period`, `newest`, `oldest`.

**Payments** — several per call. `amount` at most the balance (**422**: a credit is an adjustment); `paidAt` default today, not in the future; `method` (`TRANSFER` `CHEQUE` `CASH` `OTHER`) defaults to the tenant's **`preferredPaymentMethod`** ([clients](#clients-crm)), else **422**. The call goes `PARTIAL`, then `PAID` (`paidAt` its last payment's day). Rent is settled before charges: each payment records its `rentPortion`, the owner statement's fee base. Paying a `PAID` or `CANCELLED` call is **422**. **Void** (`reason`) — a mistake or a bounced cheque: kept with `voidedAt`, the balance comes back; twice **422**.

**Follow-up** (le suivi) — `kind` `EXTENSION` `REMINDER` `CALL` `VISIT` `PROMISE` `FORMAL_NOTICE` `NOTE`, a `note`. **`EXTENSION` is "add X days"**: `days` (1–90, required) moves `dueDate` (kept: `originalDueDate`; `extendedDays` adds up), only on a call still owed; it re-arms the overdue reminder. `PROMISE` takes `promisedFor`. `days` on another kind, `promisedFor` on anything but a promise: **422**.

**Adjust and cancel** — a line `{ label, amount }` (signed; never zero) moves the total, never below what was paid (**422**). Cancel needs a `reason` and nothing paid (void the payments first, **422**); its rebilled expenses and utility overflows go to the next call.

**Documents** — the avis d'échéance (`RENT_CALL`, numbered `AE-G0001-YYYYMM`) of any call not cancelled; the receipt (`RENT_RECEIPT`, `Q-G0001-YYYYMM`) once something was paid: a **quittance** when paid in full (rent and charges shown apart), a receipt for a part payment otherwise.

**Owner statement** (relevé de gérance) — one per unit and month, **cash basis** for rent: the payments received up to the month's end that are on no statement yet (`RENT_COLLECTED`), the fee — `feeRate` × their rent portion (× the whole payment with `feeOnCharges`) — and its VAT, the `OWNER` charges falling in the month, the `OWNER` expenses not yet deducted, the `OWNER` utility bills the agency paid and not yet deducted (`OWNER_UTILITY`), and any counted payment voided since (`ADJUSTMENT`, its fee given back). **Short stays** of the property are counted by **check-out day**: each `DAILY_RENT` stay `CHECKED_OUT` with its check-out day before the month's end and on or after the unit's start, in the statement's currency, and on no statement yet. It counts once, ever. Each such stay gives a `STAY_REVENUE` line (its accommodation, `reservationId` set), a `MANAGEMENT_FEE` line (the stay's own `agencyFeeAmount`) and a `CHANNEL_COMMISSION` line (what the platform kept). The cleaning fee is the agency's and the taxe de séjour the commune's, so neither is on the statement. VAT (`feeVatRate`) is taken on the whole fee, rent and stays together. Lines are signed from the owner's side. `rentCollected`, `stayRevenue`, `channelCommission`, `feeAmount`, `feeVat`, `deductions` (including the commission), **`netDue`** = rent collected + stay revenue − deductions (may be negative). `POST /managed-units/:id/statements/:month` computes or recomputes the `DRAFT` (a month not started **422**); the daily schedule drafts last month's for every active unit. **Issue** recomputes it one last time, freezes it (`ISSUED`; recomputing **422**) and owes each **current owner** their share of `netDue` (`payouts`: `clientId`, `share`, `amount`; equal shares when none is recorded; the odd centime to the larger share); with nothing owed it is `PAID` at once. **Payout paid** — `method` defaults to the unit's `ownerPaymentMethod`, then the owner's preferred one, else **422**; once every owner is paid the statement is `PAID`. Its document is `OWNER_STATEMENT`, numbered with its ref `G0001-YYYYMM-R`, issued statements only. Compute statements in month order: a payment is counted on the first statement that takes it.

**Summary** — `month` (default this month): `activeUnits`; `rent` — `expected` (called for periods starting that month), `collectedOnExpected`, `collected` (received that month), `outstanding` and `overdueCount`/`overdueAmount` (today); `fees` — `earned`, `vat`, `statements`, `draftStatements` (that month's statements); `charges` falling that month by who bears them (`tenant`, `owner`, `agency`, expenses included); `owners` — `owed` (unpaid payouts), `paidOut` (that month); `utilities` — `billed` (bills for that month consumed), `byBearer` (`tenant`, `owner`, `agency`), `overflow`, `overflowBilled` and `overflowPending` (all time), `unpaidProviderBills`/`unpaidProviderAmount` (bills the agency pays, unpaid), `missingBills` (contracts with no bill for `missingBillsMonth`, the month before). In the agency's default currency.

Timeline events, on the property and the first tenant, with `{ rentCallId, ref }`: `RENT_CALL_ISSUED` (`totalDue`, `dueDate`, the period), `RENT_PAYMENT_RECORDED` (`amount`, `method`, `paidAt`, `status`), `RENT_PAYMENT_VOIDED` (`amount`, `reason`), `RENT_DUE_EXTENDED` (`days`, `from`, `dueDate`), `RENT_FOLLOW_UP` (`kind`, `promisedFor`); `OWNER_PAYOUT_PAID` on the property and the owner (`ownerStatementId`, `amount`, `method`).

Permissions: `management:read`, **`rent:collect`** (payments, follow-ups, the avis and the quittance, utility bills) — every role; **`management:manage`** (units, charges, utility contracts, a lease's billing, computing statements), **`rent:void`** (void, adjust, cancel), **`owner-payout:settle`** (issue, pay owners) — OWNER and MANAGER.

## Commissions

```http
GET   /commissions?status=&source=&from=&to=&sort=&page=&limit=
GET   /commissions/summary?from=&to=
GET   /commissions/:id
POST  /commissions/:id/invoiced   { at? }
POST  /commissions/:id/paid       { at? }
POST  /commissions/:id/unpaid
POST  /commissions/:id/invoice    { dueDate?, locale? }   → the invoice document
```

The agency's commission ledger: every line earned, or still to be earned, on a [sale](#sales) or a [lease](#leases). Lines are written by those closes — one per side, `{ id, side, amount, currency, notes, earnedAt, invoicedAt, paidAt }` — and carried in the sale's or lease's own response; here they are read across the agency and settled.

- **`status`** is derived: `PENDING` (not earned — a sale still at its compromis), `EARNED` (the acte, or the lease signed), `INVOICED`, `PAID`. Earned is not received. Each line names its `source` (`{ kind: SALE | LEASE, id, ref, property }`). Lines of a **cancelled** sale are never listed: they will not be earned.
- Filters: `status`, `source` (`SALE` / `LEASE`), `from` / `to` on the day it was earned. Sorts: `earned` (default, latest first, pending last), `newest`, `oldest`.
- **`invoiced`** and **`paid`** take `at` (`YYYY-MM-DD`, default today in Casablanca). Only an **earned** line (**422** otherwise), never dated before the day it was earned (**422**). Paid needs no invoice first. Marking what is already marked changes nothing — the first date stands. **`unpaid`** clears a payment recorded by mistake (**422** when there is none). Once a line has a live [invoice](#invoices), **`paid`** and **`unpaid`** are `422`: it is paid by recording the [payment](#payments) (`POST /payments`) and unpaid by voiding it; the line follows its invoice, paid on the day the settling payment came in.
- **`summary`** — commission earned between `from` and `to`, per currency: `earned`, `paid`, `outstanding`, `bySource` (`sales`, `leases`), and `pending` now (sales at their compromis).

Permissions: **`commission:read`** and **`commission:settle`** — OWNER and MANAGER. A sale or lease still shows its own lines to whoever can read it.

### The invoice (facture d'honoraires)

**`POST /commissions/:id/invoice`** issues a [document](#documents) of kind `COMMISSION_INVOICE` from an earned line, and answers with it (`201`; the PDF is made in the background like every document's). Needs `commission:settle` and the `DOCUMENTS` module.

- **Made out to** the line's side: on a sale the sellers (`MANDATOR`) or the buyers (`COUNTERPARTY`), on a lease the landlords or the tenants — every one of them, with their address, and their ICE and RC for a company.
- **Amounts:** the line's `amount` is **HT** (like the [tariffs](#agency-settings) it is priced from). The agency's `feeVatRate` (default 20 %) is added on top and the invoice prints HT, VAT and TTC, and the TTC in words. Rounded half up to the centime. All of it is frozen in the snapshot: a later change to the rate never changes an issued invoice.
- **Numbering:** its own yearly series, `FA-2026-0001`, allocated in the issuing transaction — a refused or failed issue burns no number, and shared with every [invoice](#invoices) of the agency. Never an edition number, never voided: a wrong invoice is [credited](#invoices) (`POST /invoices/:id/credit`), which keeps its number in the register; credited in full, the line can be invoiced again and takes the next number.
- **In the books:** issuing also records the [invoice](#invoices) (`source: COMMISSION`, billed to the first party of the side, PAID at birth when the line was already marked paid) — `GET /invoices?commissionId=` lists them. The document is its print and is never voided (`422`).
- **One live invoice per line:** issuing while one that is not CANCELLED exists is `409` (its `invoiceId` and `number` in `details`) — credit it first. A partial unique index backs this. `GET /commissions` and `/commissions/:id` show it as `invoice: { invoiceId, documentId, number, status } | null` (the invoice's status).
- **Marks the line invoiced** on the invoice's date when it was not already. Crediting the invoice in full clears `invoicedAt` again (the line is EARNED). A line already marked **paid** prints *Acquittée le …* instead of the bank details.
- **`dueDate`** (`YYYY-MM-DD`, not before today): absent, the invoice reads *payable à réception*. **`locale`** as for every document.
- **Refused (`422`)** for a line not earned yet, a zero amount, a sale or lease with nobody on that side, or an agency missing its legal identity — the usual `ice`, `rc`, `address`, `phonenumber`, **plus `taxId`** (the IF), which an invoice must carry.
- **Template:** `COMMISSION_INVOICE` in [document templates](#document-templates). The snapshot: `number`, `issuedAt`, `agency`, `invoice { issueDate, dueDate, paidOn, currency, amountHT, vatRate, vatAmount, amountTTC, notes }`, `billedAs` (`SELLER` `BUYER` `LANDLORD` `TENANT`), `billedTo[]` (parties, as on a mandate), `transaction { kind, ref, side, amount, currency, date, notary }` (the sale price and the acte, or the monthly rent and the signature), `property` (as on a lease).

## Invoices

Design and reasoning: [FINANCE.md](FINANCE.md). The agency's invoices and credit notes (avoirs) — its fees, never rent. Needs the **`FINANCE`** module; **`invoice:read`**, **`invoice:issue`**, **`invoice:credit`** — OWNER and MANAGER.

| Method | Path | |
|---|---|---|
| `GET` | `/invoices` | Paged. Filters: `kind` (`INVOICE` `CREDIT_NOTE`), `status`, `state` (`OPEN`: issued and still owed; `OVERDUE`: open, past its due date), `source` (`COMMISSION` `MANAGEMENT_FEE` `MANUAL`), `clientId`, `commissionId`, `from` / `to` (issue date), `q` (part of the number). `sort`: `issued` (default), `newest`, `oldest`, `due`. |
| `GET` | `/invoices/:id` | |
| `POST` | `/invoices` | A **draft**: `clientId`, `lines[]` (`label`, `quantity` default 1, `unitPriceHT`, `vatRate` default the agency's `feeVatRate`), `dueDate?`, `currency?`, `notes?`. `201`. |
| `PATCH` | `/invoices/:id` | A draft only (`422` once issued). `lines`, when sent, replaces them all. |
| `DELETE` | `/invoices/:id` | A draft only (`422` once issued) → `{ deleted: true, id }`. |
| `POST` | `/invoices/:id/issue` | DRAFT → ISSUED: the next `FA-YYYY-NNNN`, dated today in the agency's zone, and its PDF (an `INVOICE` [document](#documents), made in the background). `locale?`. `422` for a zero total, a due date before today, or an agency without its `taxId` (IF) — a refusal burns no number. |
| `POST` | `/invoices/:id/credit` | A **credit note** (`AV-YYYY-NNNN`, a `CREDIT_NOTE` document) against an issued invoice — the only way to take one back. `reason` (printed), `lines?`: absent, in full (only while nothing is paid or credited yet). Never beyond what the invoice still bills (`422`, naming both amounts). Returns the credit note, `201`. The invoice becomes PARTIAL, or CANCELLED when credited to zero; a commission's line is then EARNED again. |

An invoice reads with its `lines`, `client { id, displayName }`, `creditedInvoice` (on a credit note), `creditNotes[]`, `document { id, kind, number, status, renderStatus } | null` (its print), and two computed fields: **`outstanding`** (TTC − paid − credited, `"0.00"` once settled, cancelled or for a credit note) and **`overdue`**.

- **Amounts:** HT on each line; VAT per line at its rate, rounded half up to the centime; `totalTTC = totalHT + totalVAT`. A credit note's totals are positive — its `kind` says they count against.
- **Never edited, deleted or voided once issued.** Voiding its document is `422` too: issue a credit note.
- **Templates:** `INVOICE` and `CREDIT_NOTE` in [document templates](#document-templates). The snapshot: `number`, `issuedAt`, `agency`, `billedTo` (one party, as on a mandate), `invoice { issueDate, dueDate, currency, notes, totalHT, totalVAT, totalTTC, vat[] { rate, base, vat } }`, `lines[] { label, quantity, unitPriceHT, vatRate, totalHT, totalVAT }`, `credits { number, issueDate, reason } | null` (on a credit note: the invoice it credits).

## Payments

Design and reasoning: [FINANCE.md](FINANCE.md#payments-f2). Money received for the agency's invoices (not rent: that is `/rent-calls`). Needs the **`FINANCE`** module; **`payment:read`**, **`payment:record`**, **`payment:void`** — OWNER and MANAGER.

| Method | Path | |
|---|---|---|
| `GET` | `/payments` | Paged. Filters: `clientId`, `invoiceId` (allocated to it), `method`, `from` / `to` (received), `voided` (`true` / `false`). `sort`: `received` (default), `newest`, `oldest`. |
| `GET` | `/payments/:id` | |
| `POST` | `/payments` | `clientId`, `amount`, `method` (`TRANSFER` `CHEQUE` `CASH` `OTHER`), `receivedAt?` (default today, never in the future), `currency?`, `reference?`, `bank?`, `notes?`, and either `allocations[] { invoiceId, amount }` or `onAccount: true` — neither: the client's open invoices, oldest first. `201`. |
| `POST` | `/payments/:id/allocations` | Spreads what the payment still holds on account: `allocations?` (absent: oldest first). `422` when it is allocated in full, voided, or the client owes nothing. |
| `POST` | `/payments/:id/void` | `reason`. Every invoice it paid owes that money again; a commission paid with it is unpaid again. Idempotent. |

A payment reads with `client { id, displayName }`, `allocations[] { invoiceId, amount, vatAmount, invoice { id, number, status, commissionId } }`, and **`unallocated`** (on account; `"0.00"` once voided). An invoice now reads with its `allocations[] { amount, vatAmount, vatDate, payment { id, receivedAt, method, reference, voidedAt } }`. An allocation also carries `vatDate`, the day its VAT is due (the VAT report). Allocations are append-only: spreading more of a payment onto an invoice it already part-paid adds a row.

- **Refused (`422`)**, naming the amounts: an invoice that is not one of the client's open invoices (or in another currency), an invoice paid beyond what it owes, allocations beyond the payment, `onAccount` with `allocations`.
- **`vatAmount`**: the VAT a part carries, in proportion of the invoice net of its credit notes; the part that settles it takes what is left, so the parts add up exactly.

## Receivables

Design and reasoning: [FINANCE.md](FINANCE.md#receivables-and-reminders-f3). What the agency is owed. Needs the **`FINANCE`** module; **`invoice:read`** (the letter: **`invoice:issue`**) — OWNER and MANAGER.

| Method | Path | |
|---|---|---|
| `GET` | `/receivables` | The aging table: `{ asOf, reminderDays, totals[], clients[] }`. A row per client and currency: `client { id, displayName }`, `currency`, `notDue`, `d1to30`, `d31to60`, `d61to90`, `d90plus`, `total`, `onAccount`, `balance`, `oldestDue`, `maxDaysOverdue`. Filter: `clientId`. |
| `GET` | `/receivables/clients/:clientId` | One client's account: `totals[]`, `invoices[] { id, number, currency, issueDate, dueDate, totalTTC, outstanding, daysOverdue, bucket, level, reminders[] }`, `onAccount[] { paymentId, receivedAt, method, reference, currency, unallocated }`. `404` for another agency's client. |
| `POST` | `/invoices/:id/reminder-letter` | `locale?`. A `PAYMENT_REMINDER` document numbered `<invoice number>-R<rank>`, rendered in the background. `201`. `422` unless the invoice is open and overdue. |

An invoice now reads with `reminders[] { id, kind (ALERT, LETTER), level, daysOverdue, documentId, createdAt }`. The agency carries `invoiceReminderDays` (default `[7, 15, 30]`; `[]` stops the alerts), set with `PATCH /agency`.

## VAT report

Design and reasoning: [FINANCE.md](FINANCE.md#vat-report-f4). The VAT collected on the agency's fees, to declare. Needs the **`FINANCE`** module; **`finance:report`** — OWNER and MANAGER.

| Method | Path | |
|---|---|---|
| `GET` | `/finance/vat` | `period` (`2026-12` or `2026-Q4`, required), `basis` (`CASH`, the régime d'encaissement; `ACCRUAL`, the régime des débits; absent, the agency's `vatBasis`). Returns `{ basis, period { label, from, to, over }, totals[] { currency, base, vat, ttc, rates[] { rate, base, vat, ttc } }, late, lines[] }`. A line: `date`, `type` (`RECEIPT` `REVERSAL` on a cash basis; `INVOICE` `CREDIT_NOTE` on an accrual basis), `late`, `currency`, `invoice { id, number, issueDate }`, `credits { id, number }` (a credit note), `client { id, displayName, ice }`, `payment { id, receivedAt, method, reference }` (cash basis), `base`, `vat`, `ttc`, `rates[]`. Amounts are signed. |
| `GET` | `/finance/vat/export.csv` | The same parameters; one row per line and rate. |

## Journal

Design and reasoning: [FINANCE.md](FINANCE.md#journal-f5). The agency's books as journal entries, for its accountant. Needs the **`FINANCE`** module; **`finance:export`** — OWNER and MANAGER (changing the settings: **`agency:update`**, OWNER).

| Method | Path | |
|---|---|---|
| `GET` | `/finance/settings` | `{ vatBasis, accounts { clients, revenue, vatCollected, vatPending, bank, cheques, cash }, journals { sales, bank, cash, misc }, defaults { accounts, journals } }`. |
| `PATCH` | `/finance/settings` | `vatBasis?` (`CASH` `ACCRUAL`), `accounts?`, `journals?`: each key a value to set (an account: letters and digits, up to 20; a journal code: capitals and digits, up to 6) or `null` for the default back. Returns the settings. |
| `GET` | `/finance/journal` | `period`: a month (`2026-12`), a quarter (`2026-Q4`) or a year (`2026`). Returns `{ period, vatBasis, accounts, journals, totals[] { currency, debit, credit, balanced }, balances[] { currency, account, debit, credit, balance }, late, entries[] }`. An entry: `journal`, `date`, `piece`, `label`, `currency`, `late`, `source { type (INVOICE CREDIT_NOTE PAYMENT PAYMENT_VOID VAT_DUE VAT_DUE_REVERSED), id }`, `lines[] { account, label, debit, credit, client { id, displayName } }`. |
| `GET` | `/finance/journal/export.csv` | `period`. One row per line: Journal, Date, Pièce, Compte, Tiers, Code tiers, Libellé, Débit, Crédit, Devise, Saisie tardive. |

## Subscriptions

Design and reasoning: [SUBSCRIPTIONS.md](SUBSCRIPTIONS.md).

```http
GET   /subscription                                    session — any member

GET   /admin/plans                                     X-Admin-Key
POST  /admin/plans                                     { code, name, features[], maxAgencies?, maxSeats?, maxProperties?, maxActiveListings?, aiGenerationsPerMonth?, priceMonthly?, currency? }
PATCH /admin/plans/:code                               same, minus code; isActive: false retires it
GET   /admin/subscriptions?phase=&planCode=&expiringWithinDays=&page=&limit=
GET   /admin/tenants/:tenantId/subscription            state, usage, last 50 events
PUT   /admin/tenants/:tenantId/subscription            { planCode, status?, periodStart?, periodEnd? | months? | openEnded?, graceDays?, amount?, currency?, paymentReference?, note? }
POST  /admin/tenants/:tenantId/subscription/renew      { months, amount?, currency?, paymentReference?, note? }
POST  /admin/tenants/:tenantId/subscription/suspend    { reason }
POST  /admin/tenants/:tenantId/subscription/resume     { note? }

GET   /subscription/invoices?page=&limit=              session — OWNER (agency:update): the tenant's platform invoices
GET   /subscription/invoices/:id/html | /pdf           its page, its PDF (503 without a renderer)

GET   /admin/platform-invoices?tenantId=&kind=&from=&to=&page=&limit=
GET   /admin/platform-invoices/:id                     and /:id/html, /:id/pdf
POST  /admin/subscription-events/:eventId/invoice      an event that recorded money but no invoice
POST  /admin/platform-invoices/:id/credit              { reason } — cancels it in full (PA-…)
```

- **`GET /subscription`** returns `{ plan: { code, name }, status, phase, readOnly, graceEndsAt, daysLeft, currentPeriodStart, currentPeriodEnd, features: { REQUESTS: true, … }, usage: { seats: { used, limit }, agencies, properties, activeListings, aiGenerations }, aiAllowanceResetsAt }`. A `limit` of `null` means unlimited. The operator's `note` and the reason for a suspension are never in it.
- **`phase`** is one of:
  - `TRIAL`, `ACTIVE`: full access.
  - `GRACE`: past the end, still full access. Show the renewal banner.
  - `EXPIRED`, `SUSPENDED`: read-only.
  - `NONE`: no subscription.
- **Three errors**, each with its own code, so a screen can offer an upgrade or a renewal instead of "ask your owner":
  - **402 `SUBSCRIPTION_READ_ONLY`** `{ phase, periodEnd, graceEndsAt }`: any write while read-only. `/me`, `/notifications` and the public routes are exempt.
  - **403 `FEATURE_NOT_IN_PLAN`** `{ feature, plan }`: the module is locked, for reads too.
  - **403 `PLAN_LIMIT_REACHED`** `{ limit, max, used, adding, plan }`: adding would go past a limit. Nothing that already exists is taken away.
- **PUT** starts a subscription or changes its plan, dates or grace.
  - A new subscription needs exactly one of `periodEnd`, `months` or `openEnded`; otherwise **422**.
  - A retired plan is **409**, unless the tenant is already on it.
  - A suspended subscription stays suspended through a PUT.
- **renew** moves the end `months` forward, from whichever is later: now or the current end. An open-ended subscription is **409**. Suspend and resume are idempotent.
- **Platform invoices** ([FINANCE.md](FINANCE.md#platform-invoices-f6)): an event that records an `amount` is invoiced in the same transaction when the platform's identity is configured (`PLATFORM_*`): `PF-YYYY-NNNN`, paid, the amount taken as TTC. Each event in the history carries `platformInvoice { id, number }` or `null`. A platform invoice reads with `kind`, `number`, `tenant`, `agency`, `issueDate`, `currency`, `vatRate`, `totalHT`, `totalVAT`, `totalTTC`, `label`, `paidAt`, `paymentReference`, `reason`, `creditedInvoice`, `creditNote`. Invoicing an event twice, or crediting an invoice twice: **409**. An event without money, a credit note credited, or the platform's identity missing (naming the env keys): **422**.
- **`POST /admin/tenants`** and **`/admin/bootstrap`** accept `planCode` and `trialDays`, and return the trial they started.

## Support tickets

Design and reasoning: [SUPPORT.md](SUPPORT.md).

```http
GET   /support-tickets?status=&type=&priority=&createdById=&search=&sort=&page=&limit=
POST  /support-tickets                                 { type, subject, description, priority?, context?: { pageUrl?, appVersion?, userAgent? } }
GET   /support-tickets/:id                             with messages, oldest first
POST  /support-tickets/:id/messages                    { body }
POST  /support-tickets/:id/close
POST  /support-tickets/:id/reopen

GET   /admin/support-tickets?status=&type=&priority=&agencyId=&search=&sort=&page=&limit=   X-Admin-Key
GET   /admin/support-tickets/:id                                                            X-Admin-Key
```

- **Types:** `BUG` `FEATURE_REQUEST` `INCIDENT` `ACCOUNT_ACCESS` `DATA_CORRECTION` `DATA` `SUBSCRIPTION` `OTHER`.
- **Priorities:** `LOW` `NORMAL` (the default) `HIGH` `URGENT`.
- **Numbering:** each ticket gets a `ref` from the agency's yearly series, e.g. `TCK-2026-0001`.
- **Visibility:** every member sees every ticket of the agency. `createdById=me` narrows the list to your own. `search` matches the subject or the ref.
- **Sorts:** `newest` (the default), `oldest`, `priority` (`URGENT` first).
- **No edits.** There is no `PATCH` and no `DELETE`. Follow-ups are messages. A message on a `CLOSED` ticket is **422**: reopen it first. A message on a `WAITING_ON_AGENCY` ticket moves it back to `OPEN`.
- **Moves:**
  - `close` works from any status but `CLOSED`, and stamps `closedAt`/`closedById`.
  - `reopen` works from `RESOLVED` or `CLOSED`, and clears them.
  - Repeating a move is **200**, unchanged. An illegal move is **422**. A concurrent move is **409**.
- **Read-only subscriptions:** support works even when the subscription is read-only, so a locked-out agency can still ask for help.
- **Admin:** read-only for now, across agencies. Each ticket carries its `agency` (`id`, `name`, `agencyRef`). The default sort is `queue`: most urgent first, then longest waiting. `newest` and `oldest` are also available.

## Mandates

```http
GET   /mandates?status=&type=&transactionType=&propertyId=&listingId=&clientId=&endingBefore=&sort=&page=&limit=
POST  /mandates
GET   /mandates/:id
PATCH /mandates/:id
POST  /mandates/:id/generate     { locale? }        → the document to print and sign
POST  /mandates/:id/terminate    { reason }
POST  /mandates/:id/fulfil
```

An owner's authorisation for the agency to market a property. Design: [DOCUMENTS.md](DOCUMENTS.md).

`POST` requires `propertyId` and `transactionType`. Optional: `listingId` (must be this property's, of this type — **422** otherwise), `type` (`SIMPLE` default, `EXCLUSIVE`, `SEMI_EXCLUSIVE`), `price` (numeric string), `currency`, `startDate` / `endDate` (`YYYY-MM-DD`; the end date is the last day in force), `tacitRenewal`, `noticeDays`, `notes`, `assignedToId` (absent: the creator), `parties`, `fees`. **Left out, `fees` come from the agency's [tariffs](#agency-tariffs)** for the transaction type (`fees: []` for none), and `endDate`, `tacitRenewal` and `noticeDays` from its [`mandateDefaults`](#agency-defaults) for the type, when it set any (`endDate: null` / `noticeDays: null` for none). A default term counts from `startDate` or, before one is set, from today. The ref is allocated: **`MAN-2026-0007`**, per agency, restarting every January (in Casablanca time).

- **`parties`** `[{ clientId, role?, share? }]` — `role` is `OWNER` (default) or `REPRESENTATIVE`. **Absent, they are prefilled** from the property's current `FULL` and `INHERITANCE` owners, primary first; a usufructuary or bare owner is left for you to add deliberately. Each must be a client of your agency (**422**).
- **`fees`** `[{ side, mode, rate?, amount?, months?, notes? }]` — at most **one rule per side**: `MANDATOR` (the seller or landlord) and `COUNTERPARTY` (the buyer or tenant). `mode: RATE` takes a `rate` (percent of the price, above 0, at most 100); `mode: FIXED` an `amount` in the mandate's currency; `mode: MONTHS` — **rental mandates only** — a number of monthly rents in `months` (above 0, at most 24; `1.5` is a month and a half). On a rental mandate the **price is the monthly rent**, so a `RATE` is a percent of one month's rent. Anything but exactly the one value its mode takes is **422**, and so is `MONTHS` on a sale. A side with no rule pays nothing.

Responses add **`feeEstimates`** (`[{ side, estimatedAmount }]` — a rate or months priced against the mandate price, exact to the centime), **`feeTotal`** (null while a rate or months has no price to apply to), **`warnings`** (`NO_PRICE`, `NO_FEES`, `NO_END_DATE` on an exclusive) and **`isPastEnd`**, plus `parties`, `fees` and the mandate's `documents` (`{ id, number, status, signedAt }`).

### Lifecycle

| Status | How it gets there |
|---|---|
| `DRAFT` | `POST` — terms editable, printable as often as needed |
| `ACTIVE` | **only** by uploading the signed scan of its document (`POST /documents/:id/signed`) |
| `EXPIRED` | the daily sweep, the day after `endDate` — never with `tacitRenewal` |
| `TERMINATED` | `terminate`, from `DRAFT` (abandoned) or `ACTIVE` (ended early), with a `reason` |
| `FULFILLED` | the sale's acte (sale mandate) or the signed lease (rental mandate); or `fulfil`, from `ACTIVE` |

- **`PATCH` works on a `DRAFT` only** (**422** otherwise — once signed, the terms are what was signed). `parties` and `fees`, when sent, **replace** the lists. `propertyId` and `transactionType` never change; `listingId` and `assignedToId` take `null`. **Editing voids the unsigned document**: it prints the old terms.
- **`generate`** issues the document from the current terms (a `DRAFT` only). It needs at least one party and the agency's [legal identity](#agency-settings) — **422** naming everything missing. Reissuing voids the previous unsigned one; editions are numbered `MAN-2026-0007`, then `MAN-2026-0007-2`, `-3`.
- **Signing** activates it in the same transaction, from `startDate` or, when empty, the signing day. A mandate whose `endDate` has already passed cannot be signed (**422**).
- **One ACTIVE exclusive per property and transaction type** (`EXCLUSIVE` and `SEMI_EXCLUSIVE` both count): signing a second is **409**, and the signature rolls back with it. Simple mandates coexist.
- `terminate` and `fulfil` are idempotent; an illegal move is **422**. Terminating a draft voids its unsigned document. There is no `DELETE`.

Timeline events, on the mandate, its property, its listing and its first party: `DOCUMENT_GENERATED` / `DOCUMENT_SIGNED` / `DOCUMENT_VOIDED`, `MANDATE_SIGNED`, `MANDATE_ENDED` (`{ end, reason }`). Manual activities link with `mandateId`.

**Listings** carry **`mandate`** — `{ id, ref, type, status, endDate }` of the ACTIVE mandate of the listing's own transaction type on its property, or `null` — and filter on **`hasMandate=true|false`**. A warning only: **publishing never requires a mandate**. The listing's **`isExclusive`** and **`commissionRate`** are read off that mandate: exclusive unless it is `SIMPLE`, and the `MANDATOR` fee's rate when it is a `RATE` (`null` for a fixed or months fee, or no mandate).

Filters: `clientId` (a party), `endingBefore` (ACTIVE mandates ending before that date — the renewals to chase). Sorts: `newest` (default), `oldest`, `ending` (soonest end first, undated last).

Permissions: `mandate:read`, `mandate:create`, `mandate:update` — every role; **`mandate:terminate`** (terminate and fulfil) — OWNER and MANAGER.

## Documents

```http
GET  /documents?kind=&status=&mandateId=&clientId=&viewingId=&leaseId=&reservationId=&inspectionId=&rentCallId=&ownerStatementId=&sort=&page=&limit=
GET  /documents/:id
GET  /documents/:id/file            the generated PDF — 404 while it has none
GET  /documents/:id/html            the document as an HTML page, to show and print in the browser
POST /documents/:id/render          queue its PDF again after failed renders (503 when the server cannot render)
POST /documents/:id/signed          multipart `file`: the signed scan
GET  /documents/:id/signed-file
POST /documents/:id/void            { reason }
```

Every paper the agency issues — `MANDATE`, `VIEWING_RECEIPT`, `LEASE_CONTRACT`, `RESERVATION_CONFIRMATION`, `INSPECTION`, `RENT_CALL`, `RENT_RECEIPT` and `OWNER_STATEMENT`. Documents are **created through their subject** (`POST /mandates/:id/generate`, `POST /viewings/receipt`, `POST /leases/:id/document`, `POST /reservations/:id/document`, `POST /inspections/:id/document`, `POST /rent-calls/:id/document`, `POST /rent-calls/:id/receipt`, `POST /owner-statements/:id/document` — each `{ locale? }`, a new edition voiding the unsigned one before it), never here, and are **never edited or deleted**: a correction is a void and a new document.

A document carries `kind`, `number`, `status` (`GENERATED` → `SIGNED`, or `VOID`), `locale`, `templateKey`, **`snapshot`** — every value it prints, frozen at issue, so later edits to a client, a property or the agency never change a document already issued — and `hasFile`, `renderStatus`, `hasSignedScan`, `signedAt`, `voidedAt`, `voidReason`.

- **Two files, two moments.** The *generated* file is the PDF the API prints from the snapshot with the agency's [template](#document-templates), in the background; `renderedWith` says which template and version made it. The *signed scan* is the paper after everyone signed it — the legal evidence, uploaded by the agent.
- **The PDF is made in the background.** Issuing answers at once with `renderStatus: "PENDING"` and `hasFile: false`; a worker prints it, usually within seconds, and `GET /documents/:id` then says `RENDERED`, `hasFile: true`. Poll the document (every second or two) to swap a "preparing…" state for the download button. `renderStatus` is `PENDING` (waiting — on a server with no browser it stays so until one is installed, then the worker prints it), `RENDERING`, `RENDERED` or `FAILED` (five attempts over about half an hour failed). `POST /:id/render` queues a `FAILED` document again and answers at once, `PENDING`; **503** `RENDERING_UNAVAILABLE` on a server with no browser. A file is made once and never replaced: rendering a document that has one returns it unchanged. The document itself — numbered, signable — never waits for its file.
- **Printing in the browser: `GET /:id/html`.** The same page the PDF is printed from (the agency's template, the snapshot, the logo inlined), as `text/html` — instant, and no PDF needed to show or print a document. Fetch it with the session and show it in `<iframe sandbox="allow-same-origin allow-modals" srcdoc="…">` — **no `allow-scripts`**: a template is agency-written HTML — then call `print()` on the frame; "Save as PDF" in the print dialog gives the agent a copy. Opened on its own the page is inert (`Content-Security-Policy` with `sandbox`, nothing loaded, never framed) and never cached. Each fetch is audited as `document.page_viewed`. The **stored PDF stays the reference** copy: archived, downloaded, attached.
- **`POST /:id/signed`** takes one PDF, JPEG, PNG or HEIC, at most 15 MB, detected from its bytes (a renamed file is **422**). A `GENERATED` document only; a second scan is **409** — void and reissue to replace it.
- **Files are streamed through the API, never linked.** They carry CIN numbers and signatures, so there is no URL to share or leak: every download passes the scope and permission check, and answers `Cache-Control: private, no-store`. Storage keys never appear in a response.
- **`void`** needs a `reason` and keeps the files. A **signed mandate's** document cannot be voided (**422**) — terminate the mandate instead.
- The snapshot is one of the few places a property's **`address`** and a client's **`cin`** appear in a response: a legal paper identifies both.

Permissions: `document:read`, `document:sign` (and `render`) — every role; **`document:void`** — OWNER and MANAGER.

## Document templates

```http
GET    /document-templates                    every kind, and whether the agency has its own
GET    /document-templates/:kind              the template it prints with now (its own, or the default)
PUT    /document-templates/:kind  { html }    save the agency's own — agency:update
DELETE /document-templates/:kind              back to the platform default — agency:update
POST   /document-templates/:kind/preview  { html? }   → a PDF of a sample document
```

Each agency prints with **its own layout** per kind (`MANDATE`, `VIEWING_RECEIPT`), falling back to the platform default. A template is **HTML with [Handlebars](https://handlebarsjs.com/)**, filled from the document's `snapshot` — every snapshot field at the top level (`agency`, `number`, `parties`, `visits`, `fees`, …) plus `locale` — and printed to A4 PDF by headless Chromium. Start from `GET /document-templates/:kind`: it returns the default to copy.

**The defaults are structure only.** Every clause is a marked placeholder (*« Clause à compléter par l'agence »*); the legal wording is the agency's and its lawyer's, filled in by saving its own copy.

Helpers, and nothing else (`knownHelpersOnly`): `{{label value}}` (an enum in words: `VILLA` → "Villa"), `{{money amount currency}}` ("2 500 000,00 MAD"), `{{num value}}` ("2,5"), `{{date iso}}`, `{{time iso}}` (Casablanca time), `{{inWords value unit?}}` (French words, as a contract writes an amount in letters: `{{inWords fee.rate "pour cent"}}` → "deux virgule cinq pour cent", `{{inWords mandate.price "MAD"}}` → "deux millions de dirhams"; `"MAD"` spells dirhams and centimes, any other unit is appended as written; French whatever the locale), `eq`, `or`, `inc`, and Handlebars' own `if` / `each` / `with` / `unless`. Inline partials (`{{#*inline "x"}}…{{/inline}}`, `{{> x}}`) work within a template.

- **Saving checks the template** — it must compile and render a sample document of that kind — so a broken one is **422** before it is stored, not at the first mandate an agent prints. At most **512 KB** (an embedded logo fits). Each save is the next `version`.
- **What a template cannot do:** run code (logic-less, and JavaScript is off in the renderer), reach the network or the disk (every request but inline `data:` URIs is refused — embed images as `data:`), or print unescaped data unless it asks for it with `{{{ }}}`.
- **The legal entity** is `agency.legalForm` (`{{label agency.legalForm}}`), `agency.capital` in `agency.currency` (`{{money agency.capital agency.currency}}`), `agency.taxId` (IF) and `agency.addressCity` — each empty when not set.
- **The agency logo** is `{{agency.logo}}` — already a `data:` URI when the template runs, or empty without a logo: `{{#if agency.logo}}<img src="{{agency.logo}}">{{/if}}`. The defaults print it at the top of the header. If the logo cannot be fetched at render time the render fails (503, retried with `POST /documents/:id/render`) rather than printing the one file without it.
- **Preview** prints a made-up document of that kind, from `html` when sent (try before saving) or from the current template. **503** when the server has no browser.
- A document records the template that printed it; changing or resetting a template never changes a file already made.

Reading templates is every role's (`document:read`); changing them is the owner's (`agency:update` — OWNER only).

## Notifications

```http
GET  /notifications?unread=&kind=&page=&limit=   your own, newest first
GET  /notifications/unread-count                 { count } — what the bell polls
POST /notifications/:id/read                     { read: true }
POST /notifications/read-all                     { updated }
```

The bell. Every member reads and clears **their own** notifications in the active agency; there is no permission and no route to anyone else's (someone else's id is **404**). `unread=true` lists the unread ones, `unread=false` the read ones; `limit` is at most 100 (`all` is **422**). Poll `unread-count` every 30–60 s; it is one indexed count.

Each notification is `{ id, kind, data, links, actor, read, readAt, createdAt }`:

- **`kind`** says what happened, and the front end words it (in the member's language). **`data`** carries what it needs to do so without a second request: names, refs, titles, dates, from/to. It is structured, never text.
- **`links`** holds only the ids that are set, among `taskId`, `viewingId`, `dealId`, `requestId`, `listingId`, `mandateId`, `documentId`, `saleId`, `leaseId`, `reservationId`, `contactMessageId`, `clientId`, `propertyId`, `rentCallId`, `ownerStatementId`. Point the click at the first one that fits the kind. Deleting a record deletes its notifications.
- **`actor`** `{ id, name }` is who did it. It is `null` for a deadline or a visitor's lead.

**Email.** Each notification can also be emailed: at once (`INSTANT`), in a daily digest (`DIGEST`), or not (`OFF`). Choices are made per **category**, not per kind: `LEADS`, `ASSIGNMENTS`, `VIEWINGS`, `SALES`, `DEADLINES`, `RENTALS`, `MANAGEMENT`, `SYSTEM`. The member's own choice wins, then the agency's default for their role, then the kind's own default. See [Notification email](#notification-email).

**Rules for every kind.** You are never notified of your own action: assigning yourself, or moving your own deal, notifies nobody. Only ACTIVE members are notified. A notification is written in the same transaction as its action, so it exists exactly when the action happened.

| Kind | When | Who | `data` |
|---|---|---|---|
| `LEAD_ASSIGNED` | a lead is given to someone | the new assignee | `name`, `subject` |
| `TASK_ASSIGNED` | a task is created for, or reassigned to, someone | the new assignee | `title`, `dueAt`, `priority` |
| `DEAL_ASSIGNED` | the same, for a deal | the new assignee | `clientName`, `transactionType`, `stage`, `propertyTitle`, `propertyRef` |
| `REQUEST_ASSIGNED` | the same, for a client request | the new assignee | `clientName`, `transactionType` |
| `LISTING_ASSIGNED` | the same, for a listing | the new assignee | `transactionType`, `propertyTitle`, `propertyRef` |
| `MANDATE_ASSIGNED` | the same, for a mandate | the new assignee | `ref`, `type`, `transactionType`, `endDate`, `propertyTitle`, `propertyRef` |
| `VIEWING_ASSIGNED` | a visit is booked for, or moved to, an agent | that agent | `ref`, `scheduledAt`, `clientName`, `propertyTitle`, `propertyRef` |
| `VIEWING_CONFIRMED` / `VIEWING_CANCELLED` / `VIEWING_NO_SHOW` | someone else moves your visit | the visit's agent | as above; `reason` when cancelled |
| `DEAL_STAGE_CHANGED` | someone else moves your deal (by hand; a compromis, acte or lease has its own kind) | the deal's assignee | as `DEAL_ASSIGNED`, plus `from` |
| `MANDATE_SIGNED` | the signed mandate is uploaded | the mandate's assignee | as `MANDATE_ASSIGNED` |
| `DOCUMENT_SIGNED` | any other document (a viewing receipt) is signed | whoever issued it | `kind`, `number` |
| `TASK_COMPLETED` | someone completes a task you created | its creator | `title` |
| `TASK_REMINDER` | its `remindAt` comes | the assignee, else the creator | `title`, `dueAt`, `remindAt` |
| `TASK_OVERDUE` | its `dueAt` passes (announced within 24 h) | the assignee, else the creator | `title`, `dueAt` |
| `VIEWING_SOON` | a scheduled or confirmed visit starts within the hour | the visit's agent | as `VIEWING_ASSIGNED` |
| `MANDATE_ENDING` | an ACTIVE mandate (not tacitly renewed) ends within 30 days | its assignee, else the office | as `MANDATE_ASSIGNED` |
| `MANDATE_EXPIRED` | the nightly sweep expires it | its assignee and the office | as `MANDATE_ASSIGNED` |
| `LEAD_RECEIVED` | a visitor writes through the public site | the listing's agent; with none, the office | `name`, `subject`, `propertyTitle`, `propertyRef` |
| `SALE_COMPROMIS` / `SALE_COMPLETED` / `SALE_CANCELLED` | a sale's compromis, acte, or cancellation | the deal's agent and the office | `ref`, `buyerName`, `currency`, `propertyTitle`, `propertyRef`; `price`, `acteAt` or `reason` |
| `LEASE_SIGNED` | a lease is signed | the deal's agent and the office | `ref`, `monthlyRent`, `currency`, `signedAt`, `tenantName`, `propertyTitle`, `propertyRef` |
| `LEASE_NOTICE_GIVEN` / `LEASE_ENDED` / `LEASE_RENEWED` | notice recorded; the end; a renewal | whoever signed the lease and the office | `ref`, `tenantName`, `propertyTitle`, `propertyRef`; `givenBy`, `moveOutAt` / `endedAt`, `reason` / `renewalRef`, `startDate`, `monthlyRent` |
| `LEASE_ENDING` | the lease sweep: a lease (not tacit) reaches 90, then 30 days from its term | whoever signed it and the office | `ref`, `tenantName`, `propertyTitle`, `propertyRef`, `endDate`, `daysLeft` |
| `LEASE_NOTICE_DEADLINE` | the last day to give notice (term − `noticeMonths`) is within 30 days | as `LEASE_ENDING` | as `LEASE_ENDING`, plus `deadline` |
| `LEASE_MOVE_OUT_DUE` | the term or the move-out has come and no end is recorded | as `LEASE_ENDING` | `ref`, `tenantName`, `propertyTitle`, `propertyRef`, `moveOutAt` |
| `RESERVATION_CONFIRMED` / `RESERVATION_CANCELLED` | a reservation is confirmed (or taken confirmed); cancelled | its agent and the office | `ref`, `clientName`, `startDate`, `endDate`, `propertyTitle`, `propertyRef` |
| `RESERVATION_OPTION_EXPIRED` | the sweep expires an option | its agent, else the office | as `RESERVATION_CONFIRMED` |
| `RESERVATION_ARRIVAL` / `RESERVATION_DEPARTURE` | a confirmed stay arrives today; a stay leaves today (the agency's day) | its agent, else the office | as `RESERVATION_CONFIRMED` |
| `STAY_REQUESTED` | a visitor asks for a stay on the website | the listing's agent, else the office | as `LEAD_RECEIVED`, plus `startDate`, `endDate`, `adults`, `children` |
| `RENT_DUE_SOON` | the rent schedule: an open call is due within 3 days | whoever signed the lease and the office | `ref`, `leaseRef`, `tenantName`, `propertyTitle`, `propertyRef`, `dueDate`, `balance`, `currency` |
| `RENT_OVERDUE` | an open call's due date and grace have passed (once per due date: an extension re-arms it) | as `RENT_DUE_SOON` | as `RENT_DUE_SOON`, plus `daysLate` |
| `RENT_PAID` | a payment completes a rent call | the office | `ref`, `tenantName`, `propertyTitle`, `totalDue`, `currency` |
| `OWNER_STATEMENT_READY` | the rent schedule drafts last month's owner statement | whoever opened the gestion and the office | `ref`, `unit`, `month`, `propertyTitle`, `propertyRef` |
| `UTILITY_BILL_DUE` | a provider bill the agency pays is unpaid, due within 3 days or past (once per due date) | whoever entered the bill and the office | `label`, `unit`, `contractRef`, `dueDate`, `overdue`, `amount`, `currency`, `propertyTitle`, `propertyRef` |
| `INVOICE_OVERDUE` | the invoice reminders: an open invoice reaches one of the agency's reminder levels (`invoiceReminderDays`, default J+7 / J+15 / J+30), once per level | whoever issued the invoice and the office | `number`, `client`, `outstanding`, `currency`, `daysOverdue`, `level` |
| `CALENDAR_CONFLICT` | an imported event falls on dates already taken here | the office | `channel`, `calendarName`, `propertyTitle`, `propertyRef`, `startDate`, `endDate`, `summary` |
| `CALENDAR_SYNC_FAILED` | a calendar feed cannot be read (once a day per calendar) | the office | `channel`, `calendarName`, `propertyTitle`, `propertyRef`, `error` |
| `OFFER_MADE` | an offer or counter-offer is made | the deal's agent; the office too for a first offer | `offerId`, `ref`, `from`, `amount`, `currency`, `clientName`, `propertyTitle`, `propertyRef`; `counterOfRef` on a counter |
| `OFFER_ACCEPTED` | an offer is accepted | the deal's agent and the office | as `OFFER_MADE` |
| `OFFER_REJECTED` | an offer is rejected | the deal's agent | as `OFFER_MADE`, plus `reason` |
| `OFFER_WITHDRAWN` | an offer is withdrawn | the deal's agent; the office too when it had been accepted | as `OFFER_MADE`, plus `reason` |
| `APPOINTMENT_INVITED` | a member is put in an appointment | the members added | `appointmentId`, `kind`, `title`, `startsAt`, `endsAt`, `location`, `clientNames`, `propertyTitle`, `propertyRef` |
| `APPOINTMENT_RESCHEDULED` | an appointment's time changes | its members already in it | as `APPOINTMENT_INVITED`, plus `previousStartsAt` |
| `APPOINTMENT_CANCELLED` | an appointment is cancelled | its members | as `APPOINTMENT_INVITED`, plus `reason` |
| `APPOINTMENT_SOON` | an open appointment starts within the hour | its members | as `APPOINTMENT_INVITED` |
| `BOOKING_RECEIVED` | a visitor books a meeting on the website ([online booking](#online-booking)) | the agent booked | `bookingId`, `appointmentId`, `typeName`, `visitorName`, `phone`, `startsAt`, `endsAt` |
| `BOOKING_CANCELLED_BY_VISITOR` | the visitor cancels from their link | the agent booked | as `BOOKING_RECEIVED`, plus `reason` |
| `BOOKING_RESCHEDULED_BY_VISITOR` | the visitor moves it from their link | the agent booked | as `BOOKING_RECEIVED` (the new time), plus `previousStartsAt` |
| `REQUEST_MATCH` | a listing is published for the **first** time and answers an ACTIVE request (the 50 best) | each request's agent, else its creator | `clientName`, `score`, `transactionType`, `price`, `currency`, `propertyTitle`, `propertyRef` |

"The office" means the agency's ACTIVE OWNERs and MANAGERs.

**Deadlines** are raised by a sweep that runs every minute (task reminders, overdue tasks, upcoming visits) and by the nightly mandate sweep (endings, expiries). Each is written **once** per recipient, however many passes run. A new reminder time, due date, visit time or end date counts as a new deadline. **Retention:** read notifications are kept 90 days, any notification 180.

## Notification email

```http
GET   /me/notification-preferences        yours, with who decided each category
PATCH /me/notification-preferences        { categories?, pausedUntil? }
GET   /agency/notification-settings       each role's defaults, the digest hour
PATCH /agency/notification-settings       { defaults?, digestHour? }   agency:update
```

**Your preferences.** `GET` answers `{ pausedUntil, digestHour, categories: [{ category, mode, source }], kinds }`. `source` is `member` (you chose), `agency` (your role's default) or `default` (the platform's). `kinds` lists each category's kinds with their own default, because a category nobody chose keeps each kind's default: `OFFER_MADE` is emailed at once while the rest of `SALES` waits for the digest. `PATCH` merges: `{ "categories": { "LEADS": "OFF", "SALES": null } }` turns leads off and gives sales back to the agency. `pausedUntil` (ISO) stops every notification email until then; `null` resumes. No permission is needed, and only your own preferences can be reached.

**The agency's defaults.** `defaults` is `{ OWNER?, MANAGER?, AGENT? }`, each a category map merged in the same way. `digestHour` is 0–23 on the agency's clock (default 8). Any member may read them. Changing them needs `agency:update` and is audited as `agency.notification_settings_updated`.

**What goes out.**
- `INSTANT` queues one `notification` email in the same transaction as the notification. It says what happened, names the facts (title, client, property, reference, amount) and who did it, and links to the bell.
- `DIGEST` waits for the agency's `digestHour`. Each member then gets one `notification-digest` email, grouped by category, with at most 40 lines plus a count of the rest. What they already read in the bell is left out.
- A kind that is only useful on time handles `DIGEST` differently. `TASK_REMINDER` goes out at once. `VIEWING_SOON` and `APPOINTMENT_SOON` are not emailed.
- A member with no login email gets the bell only.
- Security mail (invitations, password reset, email verification) is not a notification and always goes out.

---

# Public catalogue

Anonymous. Every request needs `X-Agency-Key`; missing or unknown both return **403** with an identical message, so the API cannot be used to probe which keys exist.

> The public key is **not a secret** — it ships in a browser bundle. It only selects which agency's already-public data to return.

Only listings that are `ACTIVE` **on a property that is `ACTIVE`** are ever visible. CORS accepts any origin (without credentials).

**Rate limits.** The reads (listings, map, a property, a stay's availability and quote) allow `PUBLIC_READ_RATE_LIMIT` per address per minute on each route (default **1200**). That is ten times the back office's ceiling, because the caller is usually the site's SSR server, one address for every visitor. Raise it for a large catalogue or a busy site. The writes below have their own, far tighter limits. Every limit answers **429** when exceeded.

```http
GET /public/listings
```

| Query | Notes |
|---|---|
| `transactionType` | enum |
| `category` | enum, one or several: `category=DUPLEX,APARTMENT` (or the parameter repeated). A listing matches when its property is **any** of them; an unknown value answers 422 |
| `city` | case-insensitive exact match |
| `minPrice`, `maxPrice` | numeric string |
| `minBedrooms` | int |
| `minLat`, `maxLat`, `minLng`, `maxLng` | the map's viewport — all four or none, min ≤ max (422 otherwise). Matches the **public** point; a property without one is left out |
| `sort` | `newest` (default), `price_asc`, `price_desc` |
| `lang` | `FR` `AR` `EN` `ES` `ZH` — see *Languages* below |
| `page`, `limit` | default 20, **max 100** (422 above) |

```json
{
  "agency": { "name": "…", "slug": "…", "languages": ["FR", "ZH"], "defaultLanguage": "FR",
              "defaultCurrency": "MAD", "logoUrl": "https://…" },
  "items": [ { "id":"…", "transactionType":"SALE", "price":"4500000",
               "currency":"MAD", "isPriceOnRequest":false,
               "property": { "…": "…", "coverImage": { "url":"…", "thumbnailUrl":"…" } } } ],
  "page": 1, "limit": 20, "total": 2, "totalPages": 1
}
```

```http
GET /public/properties/:slug
```

Property-centric because one property can carry a live `SALE` *and* a live `DAILY_RENT` — the page shows every current offer. Returns the property, its ordered gallery, its `videos[]`, and its active `listings[]`. A property with no live listing returns **404**. Takes `?lang=` too.

**Gallery images** carry `url` (1600 px wide), `thumbnailUrl` (400×300) and **`srcset`** (800, 1600 and 2560 px). Use the srcset: a phone then fetches the 800 px file instead of the desktop one. Search results and map pins carry `url` and `thumbnailUrl` only; a card or a pin never needs more.

**Languages.** Both reads take `?lang=`. A property with a translation in that language — and the agency still working in it — is served in it; otherwise in its original language, never an error (an unknown code is **422**). **Without `?lang=`** it is served in the agency's `defaultLanguage` when that translation exists, otherwise in its original. Each property says what was served and what else exists: `"language": "ZH"`, `"availableLanguages": ["FR", "ZH"]` (original first). The `agency` block lists the agency's `languages` and `defaultLanguage`, for the site's language switcher, and its `defaultCurrency` and `logoUrl`.

**Watermark.** When the agency has its [watermark](#agency-settings) on, every catalogue photo and thumbnail carries its logo — in the URL itself, signed, so the front office has nothing to do. The slug is the same in every language. Use one URL per language on the site (`/zh/…` calling `?lang=ZH`) so each version can be indexed.

**Location.** Every public property carries `location`: its **public point**, never the precise one, or `null` when the agency has not placed it.

```json
"location": { "latitude": "33.574305", "longitude": "-7.590867", "approximate": true, "radiusMeters": 400 }
```

Draw it as a circle of `radiusMeters` (the "exact location given after booking" look), not a pin on a building: the real property is somewhere inside that circle, and never at its centre.

```http
GET /public/map?minLat=&maxLat=&minLng=&maxLng=    → { pins: [...], truncated }
```

The pins for a map viewport. The four bounds are **required** (422 without them) and it takes the same filters as `/public/listings` (`transactionType`, `category`, `city`, price, `minBedrooms`, `lang`), but no paging or sort. Each pin is a listing (`id`, `transactionType`, `price`, `currency`, `isPriceOnRequest`) with a light `property` (`id`, `slug`, `title`, `language`, `category`, `bedrooms`, `location`, `coverImage`). A property with both a live sale and a live rental gives two pins at one point; group them on the map. At most **500** pins, newest first. `truncated: true` means there were more: ask the visitor to zoom in. When the visitor pans or zooms, send the new viewport to both `/public/map` (the pins) and `/public/listings` (the cards beside them). Debounce it to one request pair per settled move.

**Never present in any public response:** the precise `latitude`/`longitude`, `address`, `commissionRate`, `isExclusive`, `assignedToId`, `agencyId`, `storageKey`, listing `status`.

```http
POST /public/contact
```

Required: `firstName`, `phone`, `body`. Optional: `lastName`, `email`, `subject`, `listingId`.

`listingId` is validated against the *public* visibility rule, so a lead cannot be attached to another agency's listing or used to probe hidden ones (404).

Returns an acknowledgement only — `{"received":true,"id":"…"}` — never the stored row.

Rate limited per IP (`PUBLIC_CONTACT_RATE_LIMIT`, default **5/min**); exceeding it returns **429**. Catalogue reads have their own, separate limit (see above).

### Public stays

```http
GET  /public/listings/:id/availability?from=&to=          → { listingId, from, to, busy: [{ startDate, endDate }], free: [...] }
GET  /public/listings/:id/quote?from=&to=&adults=&children=
POST /public/reservation-requests
```

For a visible `DAILY_RENT` listing (any other: **404**). Days are half-open (`to` is the check-out day), a window at most 400 days. **Availability** gives the days taken — never by whom or why — and the free gaps. **Quote** — as the back office's (without `conflicts`), plus `checkInTime` / `checkOutTime`.

**Request** — required: `listingId`, `startDate`, `endDate`, `adults`, `firstName`, `phone`; optional `children`, `lastName`, `email`, `body`. A lead (source `STAY_REQUEST`, with `stayStartDate`, `stayEndDate`, `adults`, `children`) answered by an agent with a [reservation](#reservations); it **holds no dates**. Refused when it could not be taken as asked: taken dates **409**, too short or too many guests **422**. Acknowledgement only, rate-limited with the contact form.

### Page-view beacon

```http
POST /public/properties/:slug/view    { listingId?, referrer?, utmSource?, lang? }   → 204
```

Sent **once by the property page, from the visitor's browser, after it loaded** — SSR serves cached pages, so the catalogue reads above never see most visits. Use `fetch(…, { method: 'POST', keepalive: true })` with the usual `X-Agency-Key`; **not** `navigator.sendBeacon`, which cannot send that header. Set a `sessionStorage` flag per property so a reload does not resend it.

```js
const key = `viewed:${slug}`;
if (!sessionStorage.getItem(key)) {
  sessionStorage.setItem(key, '1');
  const utm = new URLSearchParams(location.search).get('utm_source') ?? undefined;
  fetch(`${API}/public/properties/${slug}/view`, {
    method: 'POST', keepalive: true,
    headers: { 'Content-Type': 'application/json', 'X-Agency-Key': AGENCY_KEY },
    body: JSON.stringify({ listingId, referrer: document.referrer || undefined, utmSource: utm, lang }),
  }).catch(() => {});
}
```

- `listingId` — the listing the visitor came for (a search card's), kept only if it is one of the property's live listings. `referrer` is `document.referrer` (the request's own `Referer` is the agency's page); only its host is kept. `utmSource` wins over the referrer for links the agency tags itself.
- **Always 204, empty**, for any well-formed body: a bot, the same visitor again within 30 minutes, or a property this key cannot see (draft, archived, another agency's, unknown) records nothing and says nothing. A malformed body is **422**; a missing key **403**.
- Rate limited per IP (`PUBLIC_VIEW_RATE_LIMIT`, default **60/min**).
- No IP or user agent is stored: a visitor is a hash salted per day. See [LISTING-STATS.md](LISTING-STATS.md) for the privacy note.

### Site-view beacon

```http
POST /public/site/view    { page, path?, collectionSlug?, referrer?, utmSource?, lang? }   → 204
```

Sent **by every page of the site except a property's**, from the visitor's browser, on each page shown (client-side navigations included). A property's page sends the [page-view beacon](#page-view-beacon) instead, and only that one: [website analytics](#website-analytics) add the two up. Same transport: `fetch(…, { method: 'POST', keepalive: true })` with `X-Agency-Key`.

```js
let previous = document.referrer || undefined;        // the first page: where the visitor came from
function siteView(page, collectionSlug) {             // call on load and after each client-side navigation
  const utm = new URLSearchParams(location.search).get('utm_source') ?? undefined;
  fetch(`${API}/public/site/view`, {
    method: 'POST', keepalive: true,
    headers: { 'Content-Type': 'application/json', 'X-Agency-Key': AGENCY_KEY },
    body: JSON.stringify({ page, path: location.pathname, collectionSlug, referrer: previous, utmSource: utm, lang }),
  }).catch(() => {});
  previous = location.href;                           // the next page came from this one
}
```

- `page` (required): `HOME` `SEARCH` `COLLECTION` `TEAM` `CONTACT` `TESTIMONIALS` `ABOUT` `LEGAL` `OTHER`. Anything else, `PROPERTY` included, is **422**.
- `path` is `location.pathname`. A query or fragment sent with it is dropped, and a segment shaped like a token is stored as `:token`. **Pages opened by a token — a client form, the unsubscribe link — should send no beacon.**
- `collectionSlug` on a collection's page; kept only if it is one of the agency's active collections.
- `referrer`: `document.referrer` on the first page, the previous page's URL after a client-side navigation (`document.referrer` does not change there). Only its host is kept. `utmSource` wins over it.
- **Always 204, empty**, for any well-formed body: a bot, or the same visitor on the same page again within 30 minutes, records nothing and says nothing. A malformed body is **422**; a missing key **403**.
- The property beacon's rate limit (`PUBLIC_VIEW_RATE_LIMIT`, default **60/min** per IP) and privacy: no IP or user agent stored, a visitor is a hash salted per day.

### Client forms (public)

```http
GET  /public/client-forms/:token     open the form
POST /public/client-forms/:token     send it back — the body is the form's kind's
```

The page at `{websiteUrl}/fiche/{token}` that a [client form](#client-forms) link opens — every kind, one path: the page renders by `form.kind`. The website sends its usual `X-Agency-Key`; the token must be one of **that agency's** forms (another agency's site: **404**).

`GET` always returns `agency` (`name`, `logoUrl`, `defaultCurrency`) and `form` (`kind`, `expiresAt`, `requiresConsent`). Then, by kind:

| `kind` | `GET` also returns | `POST` takes |
|---|---|---|
| `FICHE` | `form.clientType`, `isNewClient`, `includeRequest`, `fields` (the fiche fields to show, in order); `client` (each field's value, `null` when unknown); `request` (pre-filled, or `null` when not asked) | `{ client, request? }` — `client`: any shown field, replacing what is on file; `request` exactly when the form asks for one, `transactionType` required |
| `MANDATE_DETAILS` | `mandate` (`ref`, `transactionType`, `type`); `property` (title facts, `legalStatus`, `titleDeedRef`); `parties[]` (`clientId`, `role`, `share`, `clientType`, `fields`, `client`) | `{ consent: true, parties: [{ clientId, client }], property?: { legalStatus?, titleDeedRef? }, otherOwners? }` — each a party, once; judged like a FICHE |
| `VIEWING_FEEDBACK` | `viewing` (`ref`, `scheduledAt`, `property`); `answers` (what they said before, or `null`) | `{ interest, priceFeedback?, feedback? }` |
| `OFFER` | `property`; `askingPrice` (`null` on request); `currency` | `{ amount, financing?, conditions?, validUntil? }` — above 0, valid from today |
| `RENTAL_APPLICATION` | `listing` (`property`, `monthlyRent`, `deposit`, `currency`, `availableFrom`); `prefill.jobTitle` | `{ consent: true, …the application's fields }` ([rental applications](#rental-applications)) |
| `GUEST_CHECKIN` | `stay` (`ref`, `property`, `startDate`, `endDate`, `adults`, `children`, `checkInTime`, `checkOutTime`, `expectedArrivalTime`); `guests[]` | `{ consent: true, guests: [{ fullName, idType?, idNumber?, nationality?, birthDate? }], expectedArrivalTime? }` — 1 to the booking's party |
| `REVIEW_REQUEST` | `property` (or `null`); `transactionType`; `suggestedAuthorName` | `{ authorName, authorCity?, rating? (1–5), body, language? }` — `body` up to 2000 characters, stored in `language` (default: the agency's) |

`consent: true` is required where `requiresConsent` (papers or income: loi 09-08) and stamped as the form's `consentAt`. Unknown fields are **422**, as everywhere. Answers `{"received":true}` — never the stored rows. A target that moved on — a mandate signed, a stay cancelled, a deal closed or reopened, a listing let — answers **410** with a sentence to show.

A used, revoked or expired link answers **410** with a sentence to show the client (`details.status` says which). Both routes are rate limited per IP (`PUBLIC_FORM_RATE_LIMIT`, default **20/min** each).

A `GUEST_CHECKIN` page can also read a guest's papers: `POST /public/client-forms/:token/id-scan`, multipart `front` (and `back`), answers a `guest` row to check and send with the rest — see [ID scans](#id-scans). Any other kind: **404**. Rate limited per IP (`PUBLIC_ID_SCAN_RATE_LIMIT`, default **10/min**).

### ID scans
<a id="id-scans"></a>

```http
POST /clients/id-scan                          fill a client's form          client:create
POST /reservations/:id/guests/id-scan          fill a row of a stay's guests reservation:update
POST /public/client-forms/:token/id-scan       a guest check-in's guest      website key + token
```

Multipart: `front` (a passport's data page, a card's front) and, optionally, `back` (where an e-CIN or titre de séjour carries its MRZ). JPEG, PNG or WebP, 8 MB each; anything else, or no `front`, is **422**. **Nothing is written** and the photos are not kept: the answer pre-fills a form the person checks and saves through the usual route (`POST`/`PATCH /clients`, `PUT /reservations/:id/guests`, the check-in's `POST`). Full design: [ID-SCAN.md](ID-SCAN.md).

```json
{
  "source": "MRZ",
  "documentType": "PASSPORT",
  "fields": { "firstName": "Anna Maria", "lastName": "Eriksson", "sex": "F", "birthDate": "1974-08-12",
              "nationality": "UTO", "documentNumber": "L898902C3", "expiryDate": "2012-04-15" },
  "checks": { "mrzValid": true },
  "warnings": ["EXPIRED"],
  "client": { "firstName": "Anna Maria", "lastName": "Eriksson", "sex": "FEMALE", "cin": null }
}
```

- `source`: `MRZ` (read on our server, check digits passed unless `MRZ_CHECK_FAILED`), `AI` (the agency's `idScanAiEnabled` fallback), `NONE`.
- `documentType`: a `GuestIdType` (`CIN`, `PASSPORT`, `RESIDENCE_PERMIT`, `OTHER`) or `null`. `nationality`: ISO alpha-2 where known.
- `warnings`: `MRZ_CHECK_FAILED`, `AI_UNVERIFIED`, `AI_FAILED`, `NAME_MAY_BE_TRUNCATED`, `EXPIRED`, `NOT_AN_ID_DOCUMENT`, `NOTHING_READ` — show them next to the fields.
- The client route adds `client` (`cin` only from a CIN); the two guest routes add `guest` (`fullName`, `idType`, `idNumber`, `nationality`, `birthDate`).

Back-office routes: **20/min** per member (`ID_SCAN_RATE_LIMIT`). A reservation of another agency is **404** before the upload is read.

### Website intake (public)
<a id="website-intake-public"></a>

```http
POST /public/property-submissions    an owner offers a property to sell or let
POST /public/rental-applications     the Apply button on a RENT listing
```

Leads with what came with them ([PUBLIC-FORMS.md](PUBLIC-FORMS.md)): who the visitor is — `firstName`, `phone`, optional `lastName`, `email` — lands in the [inbox](#contact-messages-lead-inbox), and what they said is kept typed beside it. Neither creates a client. Acknowledgement only (`{"received":true,"id":"…"}`), rate-limited with the contact form (`PUBLIC_CONTACT_RATE_LIMIT`).

**Property submission** (source `PROPERTY_SUBMISSION`, the office told: `PROPERTY_SUBMITTED`) — also `body` (their description), optional `subject`; the property: `transactionType` (`SALE` `RENT` `DAILY_RENT`), `category`, `city` required; `neighborhood`, `address` (internal), `totalArea`, `landArea`, `bedrooms`, `bathrooms`, `floorNumber`, `yearBuilt`, `propertyCondition`, `legalStatus`, `isFurnished`, `amenities`, `askingPrice`, `currency` (the agency's by default), `availableFrom`. Areas and price above 0 (**422**). No photos: uploads are a later phase.

**Rental application** (source `RENTAL_APPLICATION`, the listing's agent or the office told: `RENTAL_APPLICATION_RECEIVED`) — also `listingId` (a visible **RENT** listing; another kind **422**), `consent: true`, and the [application's fields](#rental-applications). A garant's details without `hasGuarantor: true`, or a garant without a name and phone, are **422**.

### Booking (public)
<a id="booking-public"></a>

```http
GET  /public/agents                                     the agents a visitor can book, with their types
GET  /public/agents/:slug
GET  /public/agents/:slug/types/:typeSlug/slots?from=&to=
POST /public/bookings                                   { agentSlug, typeSlug, startsAt, firstName, lastName?, phone, email, notes?, visitorAddress?, listingId?, lang? }
GET  /public/bookings/:token                            the visitor's booking
POST /public/bookings/:token/cancel                     { reason? }
POST /public/bookings/:token/reschedule                 { startsAt }
GET  /public/bookings/:token/calendar.ics               no X-Agency-Key: opened from an email
```

The website's usual `X-Agency-Key`. Every route is **404** when the agency's plan lacks `CALENDAR`.

**Agents** carry their public profile only (`slug`, names, `title`, `bio`, `languages`, `photoUrl`, `timeZone`) and their active `types` (`slug`, `name`, `description`, `kind`, `durationMinutes`, `locationMode`).

**Slots** returns `{ timeZone, durationMinutes, days: [{ date: "2026-11-02", slots: ["2026-11-02T08:00:00.000Z", …] }] }`. Days are on the agent's clock. Default window: now to 14 days later, at most **31 days** per call (**422**). A start is offered when the meeting fits that day's hours, respects the notice and the horizon, and, widened by the type's buffers, overlaps none of the agent's open appointments or visits.

**Booking.** `startsAt` must be one of the offered starts. It is checked again under a per-agent lock, so of two visitors racing for one slot, the second gets **409** with `details.reason: "SLOT_TAKEN"`: reload the slots. A `VISITOR_ADDRESS` type requires `visitorAddress` (**422**). Answers **201** `{ id, startsAt, endsAt, timeZone, manageToken, manageUrl }`. It creates:
- a `SCHEDULED` appointment for the agent, titled "<type> · <visitor>";
- a lead in the inbox (`source: BOOKING`, assigned to the agent, `LEAD_RECEIVED` on its timeline);
- a `BOOKING_RECEIVED` notification;
- a confirmation email to the visitor with the manage link and the `.ics`, then a reminder the day before (none for a meeting within 24 h).

**The manage link** is `{websiteUrl}/rdv/{manageToken}` (no link without a `websiteUrl`). The page calls `GET /public/bookings/:token` for `{ status, startsAt, endsAt, timeZone, location, canChange, agent, type, visitor, cancelledBy }`. Cancel and reschedule work while `canChange` is true: the meeting is open and has not started. Otherwise they are **410**. Cancelling twice is a no-op. A new time must be an offered start (**409** otherwise). The agent is notified and the visitor emailed either way. When the agency cancels or moves the appointment from the back office, the visitor is emailed too.

`POST /public/bookings`, `cancel` and `reschedule` are rate limited per IP (`PUBLIC_BOOKING_RATE_LIMIT`, default **5/min** each). The reads are limited by `PUBLIC_BOOKING_READ_RATE_LIMIT` (default **60/min**).

---

# Admin

Every `/admin` route answers to either of two credentials:

- **`X-Admin-Key`** against `ADMIN_API_KEY`. **A real secret** — Postman, scripts or another server, never a browser. Compared in constant time. When the header is sent it is the only thing checked: a wrong key is **403** even beside a valid session.
- **The session cookie of a [technical admin](#technical-admins)** — what the admin panel uses. Read from the database on every request, so disabling an admin shuts them out at once.

With neither: **401**. Signed in but not an active technical admin (any agency role, OWNER included): **403** "Not a platform operator". No `X-Active-Agency`: these routes are deliberately outside the scope machinery — they create the agency a scope would resolve to.

```http
GET  /admin/cities                       the AgencyCity registry: valid cityCode values
GET  /admin/tenants
POST /admin/tenants                      { "name": "…" }
GET  /admin/agencies
POST /admin/agencies
GET  /admin/agencies/:agencyId/members
POST /admin/agencies/:agencyId/members
POST /admin/bootstrap
POST /admin/agencies/:agencyId/close     { "reason": "…" }
POST /admin/agencies/:agencyId/reopen
POST /admin/tenants/:tenantId/close      { "reason": "…" }   every agency of the tenant
POST /admin/tenants/:tenantId/reopen
```

**Close agency** — off-boarding, since agencies and tenants are never deleted (a database trigger refuses it). Sets `status: "CLOSED"`, `closedAt` and `closedReason` (required, up to 500 characters, never shown to the agency's visitors). From then on its members get no scope in it and it leaves `GET /me/memberships`, every `/public` route answers its key with **403** "Unknown X-Agency-Key", its calendar export is **404**, no scheduled job touches it, and its queued mail is cancelled. Its data is untouched. `reopen` clears all three fields and restores everything. Both are idempotent: closing a closed agency keeps its first date and reason. An unknown id is **404**. `GET /admin/agencies` shows `status`, `closedAt` and `closedReason`. The tenant routes do the same to all its agencies in one transaction and return `{ tenantId, agencies }`.

**Create agency** — required `tenantId`, `name`, `cityCode` (3 uppercase, must exist in the registry). Optional `slug`, `ice`, `address`, `phonenumber`. Allocates `agencyRef` (`RBA-001`), a unique slug (falling back to `name-ref` on collision) and the `publicKey`.

**Add member** (add a user to an agency) — `{ "email", "firstName"?, "lastName"?, "role"?, "principalType"?, "status"? }`. The names are used only when the email has no person yet. `status` defaults to **ACTIVE** here (the column default is `INVITED`, which resolves to no scope). Someone with no login, or with an invitation still pending, is invited by email, and the response says `invited: true`. A duplicate is **409**.

### Mail

```http
GET  /admin/mail?status=&to=&template=&page=&limit=   the outbox, with each message's payload
POST /admin/mail/test   { to, note?, locale? }
POST /admin/mail/drain                    force a worker pass
POST /admin/errors/test                   fails with 500 on purpose: proves error reporting (DEPLOYMENT.md)
POST /admin/notifications/sweep           force the notification sweeps
POST /admin/notifications/digest          send every pending digest now
```

`POST /admin/notifications/sweep` runs the [notification](#notifications) sweeps now: reminders, overdue tasks, upcoming visits, and the mandate sweep, which also expires mandates past their end, as its nightly run does; the lease sweep (starts, tacit renewals, end reminders), the reservation sweep (option expiry, arrivals, departures), the calendar sync, and the [rent schedule](#gestion-locative) (rent calls, due and overdue reminders, owner statement drafts). It answers each sweep's counts under `notifications`, `mandates`, `leases`, `reservations`, `calendars` and `rent`. It is idempotent. `POST /admin/notifications/digest` sends every pending [notification digest](#notification-email) now, whatever each agency's `digestHour`, and answers `{ digests, skipped }`. A second call sends nothing new.

Mail is queued to an **outbox table**, never sent inside a request. The action
writes its mail row in its own transaction, and a worker sends it every 30
seconds with retry and backoff — so a provider outage delays delivery instead
of failing the user's action. `GET /admin/mail` shows status, attempts and
`lastError` per message.

A send that has not answered in 30 seconds is abandoned and retried. A message
left `SENDING` by a process that stopped mid-send (a deploy, a crash) is put
back in the queue after 10 minutes, counting an attempt, with `lastError`
saying it was interrupted. Delivery is therefore at least once: a message the
provider accepted just before the process stopped can arrive twice.

`MAIL_PROVIDER` selects the adapter and defaults to `console`, which logs
instead of sending — so the whole path is exercisable with no account or API
key.

Auth mail goes through the same outbox: `member-invitation`, `operator-invitation`, `password-reset` and `email-verification`. Each message's `payload` holds its link, so an operator can hand a link to someone whose mail never arrived. Filter with `?to=` (case-insensitive) and `?template=`.

**Retention.** A nightly sweep (04:00) empties the body and `payload` of a finished message (sent, failed or cancelled) after `MAIL_CONTENT_RETENTION_DAYS` (default **7**), so `payload` is `null` on older rows, and deletes the row after `MAIL_RETENTION_DAYS` (default **90**). The same sweep deletes sign-in sessions and reset, verification and invitation tokens a day past their expiry. `RETENTION_SWEEP_ENABLED=false` turns it off on an instance.

**Bootstrap** — tenant + agency + first OWNER in one transaction:

```json
{ "tenantName": "Atlas Immobilier",
  "agency": { "name": "Atlas Rabat", "cityCode": "RBA" },
  "ownerEmail": "owner@agency.ma",
  "ownerFirstName": "Omar", "ownerLastName": "Alami",
  "planCode": "PRO", "trialDays": 30 }
```

`ownerFirstName`/`ownerLastName` are optional and name an owner who has no person yet. `planCode`/`trialDays` choose the trial (defaults: `SUBSCRIPTION_TRIAL_PLAN`, `SUBSCRIPTION_TRIAL_DAYS`); configure plans first with [`/admin/plans`](#subscriptions).

Returns `{ tenant, subscription, agency, owner, ownerInvited }`. The agency object carries the `publicKey` the front office needs. An owner with no login yet is **invited**: they are emailed the link to choose their password, and `ownerInvited` is true. An owner who already has a login is simply made OWNER.

## Technical admins

The people who run the platform from the admin panel. A technical admin is a person with a `PlatformOperator` row: they sign in like anyone else (`/api/auth/sign-in/email`) and `/admin` then answers to their session. Being one grants nothing inside an agency, and no agency role grants it.

```http
GET  /admin/me                                   who is calling: { via: "session", operator } or { via: "key", operator: null }
GET  /admin/operators?status=&sort=&page=&limit=
POST /admin/operators                            { email, firstName?, lastName? }
GET  /admin/operators/:operatorId
POST /admin/operators/:operatorId/invite         a fresh invitation link
POST /admin/operators/:operatorId/disable
POST /admin/operators/:operatorId/enable
```

**Add** — makes the person behind `email` a technical admin. With no login yet they get one and an `operator-invitation` mail to choose their password (`invited: true`); its link lands on `ADMIN_APP_URL/accept-invite`. With a login already (an agency owner, say) admin access starts at once (`invited: false`). Already an admin: **409** (with an `enable` hint when disabled). **The first technical admin is added with `X-Admin-Key`.**

An operator: `{ id, role: "TECH_ADMIN", status: "ACTIVE"|"DISABLED", disabledAt, createdAt, updatedAt, person: { id, firstName, lastName }, login }`, where `login` is as in [platform users](#platform-users).

**Disable** — admin access ends on their next request; their login and agency memberships are untouched. Nobody can disable themselves (**403**), so a signed-in admin can never lock the last one out. `enable` reverses it. Both idempotent. **Invite** while no password has been chosen; an active login is **409** (they use "forgot password").

Every write is in the [audit trail](#audit-log) under `actorType: OPERATOR`, with `actorOperatorId`, `actorPersonId` and `actorUserId` when a technical admin made it, and `metadata.via` (`session` or `key`). `GET /admin/audit?actorOperatorId=` lists what one admin did.

## Platform users

Everyone on the platform, across every tenant: anyone with a login, an agency membership or admin access. Read-only.

```http
GET /admin/users?search=&agencyId=&tenantId=&role=&membershipStatus=&principalType=&login=&operator=&sort=&page=&limit=
GET /admin/users/:personId
```

```json
{ "id": "…personId", "firstName": "Amina", "lastName": "Alami", "phone": null, "createdAt": "…",
  "login": { "userId": "…", "email": "amina@agency.ma", "emailVerified": true,
             "state": "ACTIVE", "createdAt": "…", "lastSessionAt": "…" },
  "memberships": [ { "id": "…", "principalType": "EMPLOYEE", "role": "AGENT", "status": "ACTIVE",
                     "startedAt": "…", "createdAt": "…",
                     "agency": { "id": "…", "name": "Atlas Rabat", "agencyRef": "RBA-001", "status": "ACTIVE",
                                 "tenant": { "id": "…", "name": "Atlas Immobilier" } } } ],
  "operator": null }
```

`login` is `null` with no login; `state` is `INVITED` until a password is chosen. `lastSessionAt` is the latest session's last activity. Never a password, token or session id.

- `search` — every word must match the first name, last name or login email (case-insensitive): `amina alami`.
- `agencyId`, `tenantId`, `role`, `membershipStatus`, `principalType` — apply to **one** membership together: `agencyId=X&role=OWNER` is X's owners.
- `login=NONE|INVITED|ACTIVE`; `operator=true|false` (technical admins of any status, or everyone else).
- `sort=newest` (default) or `oldest`.

To add a user, [add them to an agency](#admin) (`POST /admin/agencies/:agencyId/members`) or [make them a technical admin](#technical-admins).

---

# Appendix: enums

| Enum | Values |
|---|---|
| `PropertyCategory` | `APARTMENT` `VILLA` `DUPLEX` `MAISON` `RIAD` `STUDIO` `BUREAU` `LOCAL_COMMERCIAL` `TERRAIN` `FERME` |
| `PropertyStatus` | `ACTIVE` `ARCHIVED` `DRAFT` |
| `PropertyCondition` | `NEUF` `BON_ETAT` `A_RENOVER` `EN_CONSTRUCTION` |
| `Standing` | `ECONOMIQUE` `MOYEN_STANDING` `HAUT_STANDING` `LUXE` |
| `LegalStatus` | `TITRE` `REQUISITION` `NON_TITRE` |
| `Orientation` | `NORD` `SUD` `EST` `OUEST` `NORD_EST` `NORD_OUEST` `SUD_EST` `SUD_OUEST` |
| `Amenity` | `BASEMENT` `SECURITY` `BALCONY` `TERRACE` `ELEVATOR` `AIR_CONDITIONING` `POOL` `EQUIPPED_KITCHEN` `EASY_ACCESS` `GARDEN` `OCEAN_VIEW` `HEATING` `CONCIERGE` |
| `TransactionType` | `SALE` `RENT` `DAILY_RENT` |
| `ListingStatus` | `DRAFT` `ACTIVE` `UNDER_OFFER` `SOLD` `RENTED` `WITHDRAWN` |
| `LeaseStatus` | `UPCOMING` `ACTIVE` `NOTICE_GIVEN` `ENDED` |
| `LeaseEndReason` | `TERM` `NOTICE` `MUTUAL_AGREEMENT` `EVICTION` `RENEWED` `OTHER` |
| `LeasePartyRole` | `LANDLORD` `TENANT` `GUARANTOR` |
| `OccupancyKind` | `LEASE` `STAY` `HOLD` `OWNER_USE` `BLOCK` `EXTERNAL` |
| `ReservationStatus` | `OPTION` `CONFIRMED` `CHECKED_IN` `CHECKED_OUT` `CANCELLED` `NO_SHOW` `EXPIRED` `CONVERTED` |
| `ReservationChannel` | `DIRECT` `WEBSITE` `AIRBNB` `BOOKING` `AVITO` `OTHER` |
| `ReservationCanceller` | `GUEST` `OWNER` `AGENCY` |
| `GuestIdType` | `CIN` `PASSPORT` `RESIDENCE_PERMIT` `OTHER` |
| `InspectionKind` | `ENTRY` `EXIT` |
| `InspectionStatus` | `DRAFT` `COMPLETED` |
| `DocumentKind` | `MANDATE` `VIEWING_RECEIPT` `LEASE_CONTRACT` `RESERVATION_CONFIRMATION` `INSPECTION` `RENT_CALL` `RENT_RECEIPT` `OWNER_STATEMENT` `COMMISSION_INVOICE` `INVOICE` `CREDIT_NOTE` `PAYMENT_REMINDER` |
| `ManagedUnitStatus` | `ACTIVE` `ENDED` |
| `PaymentMethod` | `TRANSFER` `CHEQUE` `CASH` `OTHER` |
| `InvoiceKind` | `INVOICE` `CREDIT_NOTE` |
| `InvoiceStatus` | `DRAFT` `ISSUED` `PARTIAL` `PAID` `CANCELLED` |
| `InvoiceSource` | `COMMISSION` `MANAGEMENT_FEE` `MANUAL` |
| `InvoiceReminderKind` | `ALERT` `LETTER` |
| `VatBasis` | `CASH` `ACCRUAL` |
| `BillingMode` | `ANNIVERSARY` `FIRST_OF_MONTH` |
| `RentCallStatus` | `DUE` `PARTIAL` `PAID` `CANCELLED` |
| `RentCallLineKind` | `RENT` `CHARGES` `CHARGE` `EXPENSE_REBILL` `UTILITY_OVERFLOW` `ADJUSTMENT` |
| `RentFollowUpKind` | `EXTENSION` `REMINDER` `CALL` `VISIT` `PROMISE` `FORMAL_NOTICE` `NOTE` |
| `ChargeFrequency` | `MONTHLY` `QUARTERLY` `YEARLY` |
| `ChargeBearer` | `TENANT` `OWNER` `AGENCY` |
| `BillingFrequency` | `MONTHLY` `QUARTERLY` `FOUR_MONTHLY` `HALF_YEARLY` `YEARLY` |
| `DueTiming` | `IN_ADVANCE` `IN_ARREARS` |
| `OwnerStatementStatus` | `DRAFT` `ISSUED` `PAID` |
| `OwnerStatementLineKind` | `RENT_COLLECTED` `MANAGEMENT_FEE` `FEE_VAT` `OWNER_CHARGE` `OWNER_EXPENSE` `OWNER_UTILITY` `ADJUSTMENT` `STAY_REVENUE` `CHANNEL_COMMISSION` |
| `UtilityKind` | `INTERNET` `WATER_ELECTRICITY` `WATER` `ELECTRICITY` `GAS` `OTHER` |
| `OccupancyStatus` | `TENTATIVE` `CONFIRMED` `CANCELLED` |
| `AgencyRole` | `OWNER` `MANAGER` `AGENT` |
| `PrincipalType` | `EMPLOYEE` `CLIENT` |
| `MembershipStatus` | `INVITED` `ACTIVE` `DISABLED` |
| `NotificationKind` | `LEAD_ASSIGNED` `TASK_ASSIGNED` `DEAL_ASSIGNED` `REQUEST_ASSIGNED` `LISTING_ASSIGNED` `MANDATE_ASSIGNED` `VIEWING_ASSIGNED` `VIEWING_CONFIRMED` `VIEWING_CANCELLED` `VIEWING_NO_SHOW` `DEAL_STAGE_CHANGED` `MANDATE_SIGNED` `DOCUMENT_SIGNED` `TASK_COMPLETED` `TASK_REMINDER` `TASK_OVERDUE` `MANDATE_ENDING` `MANDATE_EXPIRED` `VIEWING_SOON` `LEASE_ENDING` `LEASE_NOTICE_DEADLINE` `LEASE_MOVE_OUT_DUE` `RESERVATION_OPTION_EXPIRED` `RESERVATION_ARRIVAL` `RESERVATION_DEPARTURE` `CALENDAR_SYNC_FAILED` `CALENDAR_CONFLICT` `RENT_DUE_SOON` `RENT_OVERDUE` `LEAD_RECEIVED` `SALE_COMPROMIS` `SALE_COMPLETED` `SALE_CANCELLED` `LEASE_SIGNED` `LEASE_NOTICE_GIVEN` `LEASE_ENDED` `LEASE_RENEWED` `RESERVATION_CONFIRMED` `RESERVATION_CANCELLED` `STAY_REQUESTED` `RENT_PAID` `OWNER_STATEMENT_READY` `UTILITY_BILL_DUE` `REQUEST_MATCH` `OFFER_MADE` `OFFER_ACCEPTED` `OFFER_REJECTED` `OFFER_WITHDRAWN` `APPOINTMENT_INVITED` `APPOINTMENT_RESCHEDULED` `APPOINTMENT_CANCELLED` `APPOINTMENT_SOON` `CLIENT_FORM_SUBMITTED` `BOOKING_RECEIVED` `BOOKING_CANCELLED_BY_VISITOR` `BOOKING_RESCHEDULED_BY_VISITOR` `INVOICE_OVERDUE` `PROPERTY_SUBMITTED` `RENTAL_APPLICATION_RECEIVED` |
| `ClientType` | `INDIVIDUAL` `COMPANY` |
| `ClientRole` | `OWNER` `BUYER` `TENANT` `LANDLORD` `DEVELOPER` `INVESTOR` `PARTNER` |
| `LegalForm` | `SARL` `SARL_AU` `SA` `SAS` `SNC` `SCS` `SCA` `SCI` `GIE` `COOPERATIVE` `ASSOCIATION` `AUTO_ENTREPRENEUR` `SUCCURSALE` `ETABLISSEMENT_PUBLIC` `OTHER` |
| `Sex` | `MALE` `FEMALE` |
| `MaritalStatus` | `MARRIED` `SINGLE` `OTHER` |
| `ClientSource` | `WEBSITE` `AVITO` `MUBAWAB` `WHATSAPP` `WALK_IN` `INSTAGRAM` `REFERRAL` `OTHER` |
| `ContactMessageSource` | `WEBSITE` `WHATSAPP` `EMAIL` `AVITO` `MUBAWAB` `BOOKING` `STAY_REQUEST` `OTHER` `PROPERTY_SUBMISSION` `RENTAL_APPLICATION` |
| `ContactMessageStatus` | `NEW` `READ` `REPLIED` `ARCHIVED` |
| `Language` | `FR` `AR` `EN` `ES` `ZH` |
| `TranslationSource` | `AI` `MANUAL` |
| `ImageOrientation` | `LANDSCAPE` `PORTRAIT` `SQUARE` |
| `VideoKind` | `FILE` `EMBED` |
| `ActivitySource` | `MANUAL` `SYSTEM` |
| `ActivityType` | `CALL` `WHATSAPP` `EMAIL` `SMS` `MEETING` `VIEWING_NOTE` `NOTE` `SYSTEM` `OTHER` |
| `ActivityDirection` | `INBOUND` `OUTBOUND` `INTERNAL` |
| `ActivityEvent` | `LEAD_RECEIVED` `LEAD_ASSIGNED` `LEAD_CONVERTED` `CLIENT_CREATED` `LISTING_PUBLISHED` `LISTING_STATUS_CHANGED` `OWNERSHIP_CHANGED` `TASK_COMPLETED` `CONTACT_CLICKED` `REQUEST_MATCH_SHARED` `VIEWING_SCHEDULED` `VIEWING_DONE` `VIEWING_NO_SHOW` `VIEWING_CANCELLED` `DEAL_STAGE_CHANGED` `DOCUMENT_GENERATED` `DOCUMENT_SIGNED` `DOCUMENT_VOIDED` `MANDATE_SIGNED` `MANDATE_ENDED` `SALE_COMPROMIS` `SALE_COMPLETED` `SALE_CANCELLED` `LEASE_SIGNED` `LEASE_NOTICE_GIVEN` `LEASE_NOTICE_WITHDRAWN` `LEASE_ENDED` `LEASE_RENEWED` `LEASE_RENT_CHANGED` `RESERVATION_CREATED` `RESERVATION_CONFIRMED` `RESERVATION_CHECKED_IN` `RESERVATION_CHECKED_OUT` `RESERVATION_CANCELLED` `RESERVATION_NO_SHOW` `RESERVATION_EXPIRED` `RESERVATION_CONVERTED` `INSPECTION_COMPLETED` `RENT_CALL_ISSUED` `RENT_PAYMENT_RECORDED` `RENT_PAYMENT_VOIDED` `RENT_DUE_EXTENDED` `RENT_FOLLOW_UP` `OWNER_PAYOUT_PAID` `CLIENT_FORM_SUBMITTED` `OFFER_MADE` `OFFER_ACCEPTED` `OFFER_REJECTED` `OFFER_WITHDRAWN` `OFFER_EXPIRED` `APPOINTMENT_SCHEDULED` `APPOINTMENT_DONE` `APPOINTMENT_NO_SHOW` `APPOINTMENT_CANCELLED` |
| `TaskStatus` | `OPEN` `DONE` `CANCELLED` |
| `TaskPriority` | `LOW` `NORMAL` `HIGH` |
| `RequestStatus` | `ACTIVE` `PAUSED` `FULFILLED` `CANCELLED` |
| `RequestTimeframe` | `WITHIN_1_MONTH` `MONTHS_1_3` `MONTHS_3_6` `MONTHS_6_12` `LATER` |
| Request `horizon` (derived) | `OVERDUE` `WITHIN_1_MONTH` `MONTHS_1_3` `MONTHS_3_6` `MONTHS_6_12` `LATER` `UNDATED` |
| `MatchStatus` | `SHARED` `INTERESTED` `REJECTED` |
| `ViewingStatus` | `SCHEDULED` `CONFIRMED` `DONE` `NO_SHOW` `CANCELLED` |
| `ViewingInterest` | `NONE` `LOW` `MEDIUM` `HIGH` |
| `ExpenseCategory` | `SYNDIC` `TAX` `INSURANCE` `REPAIR` `MAINTENANCE` `UTILITIES` `MARKETING` `LEGAL` `OTHER` |
| `ExpensePayer` | `AGENCY` `OWNER` |
| `PriceFeedback` | `TOO_HIGH` `FAIR` `GOOD_VALUE` |
| `DealStage` | `NEW` `QUALIFIED` `VIEWING` `OFFER` `COMPROMIS` `ACTE` `WON` `LOST` |

Property reference letters: `APARTMENT→A · VILLA→V · DUPLEX→D · MAISON→M · RIAD→R · STUDIO→S · BUREAU→B · LOCAL_COMMERCIAL→L · TERRAIN→T · FERME→F`

City codes seeded: `KEN` Kénitra · `RBA` Rabat · `CAS` Casablanca · `FES` Fès · `RAK` Marrakech · `TNG` Tanger
