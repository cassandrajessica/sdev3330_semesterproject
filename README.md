# HeyCiti

HeyCiti is a local event discovery web app. Visitors browse concerts, shows, games, festivals and community events near them, filter by category, date, keyword or venue, open an event's details, and click through to Ticketmaster for tickets. Signed-in users can save events, manage their saved list, and (behind a feature flag) set preferences that power a "Recommended For You" section.

The app is a React client and an Express REST API, deployed as two separate services on Railway, with a PostgreSQL database hosted on Supabase and event data from the Ticketmaster Discovery API.

---

## Contents

1. [Course Context](#course-context)
2. [Features](#features)
3. [Architecture](#architecture)
4. [Tech Stack](#tech-stack)
5. [Project Structure](#project-structure)
6. [API Reference](#api-reference)
7. [API Design Notes](#api-design-notes)
8. [External Services](#external-services)
9. [Data Model](#data-model)
10. [Feature Flags](#feature-flags)
11. [Logging and Metrics](#logging-and-metrics)
12. [Testing](#testing)
13. [Continuous Integration](#continuous-integration)
14. [Getting Started](#getting-started)
15. [Deployment](#deployment)
16. [Design Decisions and Tradeoffs](#design-decisions-and-tradeoffs)
17. [Known Limitations and Future Work](#known-limitations-and-future-work)
18. [License](#license)

---

## Course Context

HeyCiti is one codebase used across three Collin College software development courses. This README is written to serve all three.

| Course | How HeyCiti is used | Most relevant sections |
|---|---|---|
| **SDEV 3330** (semester project) | The full application: architecture, features, deployment, data model and project management through branches and pull requests | [Architecture](#architecture), [Data Model](#data-model), [Deployment](#deployment), [Design Decisions](#design-decisions-and-tradeoffs) |
| **SDEV 3310** (API design) | The Express REST API: resources, endpoints, HTTP methods, status codes, state management, sync vs. async design and documentation | [API Reference](#api-reference), [API Design Notes](#api-design-notes) |
| **SDEV 3320** (software testing) | Weekly activities and homework are written against this project: unit tests, test doubles, equivalence partitioning, boundary value analysis, non-functional tests, TDD, CI, feature flags and telemetry | [Testing](#testing), [Continuous Integration](#continuous-integration), [Feature Flags](#feature-flags), [Logging and Metrics](#logging-and-metrics) |

---

## Features

**Browsing (no account needed)**
- Events near the browser's current location (10, 25 or 50 mile radius) or in a city the user types in (default: Dallas, TX)
- Five categories, each with its own page: Music & Nightlife, Arts & Culture, Food & Culture, Community, Active & Sports
- Keyword search from the header
- Date filters: any date, today, this weekend, next 30 days, or a custom date range
- "Popular Events" carousel (sorted by relevance) and a "Top Destinations" carousel of venues with the most upcoming events; clicking a venue filters the event grid to that venue
- Paginated event grid with a Load More button
- Event details side panel: date and time, venue, directions (Google Maps link), ticket sale dates, age restrictions, ticket limits, promoter, seat map, status warnings (cancelled, postponed, rescheduled, off sale), and a Get Tickets link to Ticketmaster

**Accounts**
- Sign up and log in with email and password, or with Google
- Password rules: 8 to 128 characters, at least one uppercase letter and one special character
- Forgot password and reset password by emailed link

**Signed-in features**
- Save and unsave events with the heart button
- Saved Events page with upcoming and past sections, search within saved events, and a "Clear past events" button
- Saved events drawer in the sidebar
- Preferences page (home ZIP code, travel radius, favorite categories) and a "Recommended For You" carousel on the dashboard, both behind the `onboarding` feature flag

**Price display**
Ticketmaster removed price ranges from most Discovery API data in 2025, so most events show "See Price on Official Seller." When a price is present, cards show "Free", "$25" or "$25 - $60".

---

## Architecture

### Classification

HeyCiti is a **monorepo** containing a **client-server application** with a **modular monolithic backend**.

- **Monorepo:** the client and server live in one Git repository, in the `client/` and `server/` folders.
- **Client-server:** the React client and the Express server are separate deployable units, each with its own `package.json`, dependencies and build. On Railway they run as two services.
- **Modular monolith:** the server's code is split into modules with separate jobs (routes, middleware, services, utils), but all of them run in one Express process, deploy together and share one Postgres connection pool.

### How the pieces communicate

```
                         Browser
   ┌────────────────────────────────────────────────┐
   │  React client (Vite)                           │
   │   - pages, components, hooks                   │
   │   - api.js: API_BASE + apiFetch (JWT header)   │
   └───────┬──────────────────────┬─────────────────┘
           │ REST/JSON over HTTPS │ direct calls from the browser
           │                      ├──> Google Identity (sign-in button)
           │                      └──> OpenStreetMap Nominatim (city name)
           ▼
   ┌────────────────────────────────────────────────┐
   │  Express server (Node.js, one process)         │
   │   routes -> middleware -> services -> utils    │
   └───┬──────────┬──────────┬──────────┬───────────┘
       │          │          │          │
       ▼          ▼          ▼          ▼
   Supabase   Ticketmaster  Google    Zippopotam.us   Resend
   Postgres   Discovery v2  token     (ZIP -> lat/lng) (email,
                            check                      optional)
```

- The client talks to the server only over REST. Every call builds its URL from `API_BASE` in `client/src/api.js`, which comes from the `VITE_API_URL` environment variable and falls back to `http://localhost:3000`.
- `apiFetch` adds the `Content-Type: application/json` header, adds `Authorization: Bearer <token>` when the user is signed in, and throws an error carrying the server's `error` message and HTTP status when a request fails.
- The server is the only part that holds API keys or talks to the database, Ticketmaster, Zippopotam.us and Resend.
- The browser calls two outside services directly: Google's sign-in button (which returns a credential the client sends to the server) and OpenStreetMap Nominatim (to turn coordinates into a city name for the location pill).

### Server layers

| Layer | Location | Responsibility |
|---|---|---|
| Entry point | `server/src/index.js` | Sets up CORS and JSON parsing, mounts routers, defines `/api/flags` and `/api/metrics`, starts the server and the daily cleanup job |
| Routes | `server/src/routes/` | HTTP handling: read the request, call services, choose the status code and JSON response. One router per area: health, auth, events, saved events, onboarding |
| Middleware | `server/src/middleware/auth.js` | Verifies the JWT on protected routes and attaches the user to `req.user` |
| Services | `server/src/services/` | Business logic and every call to an outside system: Ticketmaster, login, password reset, email, preferences, ZIP lookup, cleanup |
| Utils | `server/src/utils/` | Small, mostly pure helpers: validation, rate limiting, geohash encoding, price labels, reset tokens, feature flag check, telemetry counters |
| Database | `server/src/db.js` | One shared `pg` connection pool (SSL) |

Most services take the database (and sometimes `fetch` or a verify function) as a parameter, so unit tests can pass in fakes. Each outside API sits behind exactly one service, so a change to that API is made in one file.

### Request lifecycle example: saving an event

1. The user clicks the heart on an event card.
2. `useSavedEvents` sends `POST /api/events/saved` with the event object and the JWT.
3. `authenticateToken` verifies the token and sets `req.user`.
4. The route runs one database transaction: upsert the venue, upsert the event, insert the `saved_events` row (ignored if already saved).
5. The server responds `201`, and the client re-fetches `GET /api/events/saved` so every heart on the page updates.

---

## Tech Stack

| Area | Technology |
|---|---|
| Frontend | React 19, React Router 7, Vite 8, plain JavaScript (ES modules) |
| Backend | Node.js, Express 5 (ES modules) |
| Database | PostgreSQL on Supabase, accessed with `pg` |
| Auth | JSON Web Tokens (`jsonwebtoken`), `bcrypt` password hashing, Google sign-in (`@react-oauth/google` on the client, `google-auth-library` on the server) |
| Event data | Ticketmaster Discovery API v2 |
| Location | Browser Geolocation API, OpenStreetMap Nominatim, Zippopotam.us |
| Email | Resend (optional; links print to the server log without it) |
| Testing | Jest 30 (server), ESLint (client) |
| CI | GitHub Actions |
| Hosting | Railway (separate client and server services) |

---

## Project Structure

```
.github/workflows/ci.yml        # Server tests, client lint and build on every push
server/
  migrations/
    001_password_reset_tokens.sql
    002_onboarding.sql          # user_preferences and feature_flags tables
  jest.setup.js                 # Turns off Ticketmaster request spacing during tests
  src/
    index.js                    # Express app entry point
    db.js                       # Postgres connection pool
    middleware/
      auth.js                   # JWT verification (authenticateToken)
    routes/
      api.js                    # GET /api/health
      auth.js                   # register, login, google, forgot-password, reset-password
      events.js                 # search and event details
      saved.js                  # saved events (sign-in required)
      onboarding.js             # preferences (feature flag + sign-in required)
    services/
      ticketmaster.js           # Ticketmaster client: spacing, retries, timeout, cache, formatting
      login.js                  # Password and Google login with logging and metrics
      passwordReset.js          # Reset token creation and password update
      email.js                  # Resend email, or console output in development
      preferences.js            # Load and save onboarding preferences
      zip.js                    # ZIP code to coordinates
      cleanup.js                # Daily removal of old saved events, events and venues
      *.test.js                 # Unit tests
    utils/
      validation.js             # Registration, password and bulk-unsave validation
      rateLimit.js              # In-memory rate limiter
      geohash.js                # lat/lng to geohash for Ticketmaster
      formatPrice.js            # price_label text
      resetToken.js             # Token generation, hashing and expiry
      onboarding.js             # Onboarding flag check and preference validation
      telemetry.js              # In-memory metrics counters
      *.test.js                 # Unit tests
client/
  index.html
  vite.config.js
  src/
    main.jsx                    # React entry
    App.jsx                     # Routes and Google OAuth provider
    api.js                      # API_BASE, apiFetch, token helpers
    pages/                      # Dashboard, CategoryPage, SavedEventsPage, PreferencesPage,
                                # Login, Signup, ForgotPassword, ResetPassword
    components/                 # Layout, SiteHeader, Sidebar, EventGrid, EventCard, EventPanel,
                                # Carousel, PopularCarousel, RecommendedCarousel, LocationPicker, Icons
    hooks/                      # useSavedEvents, useUserLocation, useFlags, usePreferences, useEventPanel
    utils/                      # categories, dates, events helpers
    styles/
```

### Client routes

| Path | Page | Notes |
|---|---|---|
| `/` | Redirects to `/dashboard` | |
| `/dashboard` | Dashboard | Hero, location prompt, categories, Recommended For You (flag), Popular Events, event grid, Top Destinations |
| `/category/:categoryId` | Category page | `music`, `arts`, `food`, `community` or `sports` |
| `/saved` | Saved events | Redirects to `/login` when signed out |
| `/preferences` | Preferences | Redirects to `/dashboard` when the flag is off and to `/login` when signed out |
| `/login`, `/signup` | Auth pages | Email/password and Google |
| `/forgot-password`, `/reset-password` | Password reset | `/reset-password?token=...` comes from the email link |

---

## API Reference

### Conventions

- **Base URL:** `http://localhost:3000` locally, or the server's Railway URL in production. Every path starts with `/api`.
- **Format:** requests and responses are JSON. Send `Content-Type: application/json` with a body.
- **Authentication:** protected endpoints require `Authorization: Bearer <token>`. Tokens come from register, login or Google sign-in, contain the user's `id` and `email`, and expire after **7 days**. The server keeps no sessions; each request is verified on its own.
- **Errors:** failed requests return an `error` field. It is usually a string, but validation errors from `register`, `reset-password` and bulk unsave return an **array of strings**, one per problem.
- **Status code categories:**

| Range | Meaning in HeyCiti | Examples |
|---|---|---|
| 2xx | The request worked and the body holds the result | `200` OK, `201` created (account, saved event) |
| 4xx | Something about the request needs fixing on the client side | `400` invalid input, `401` missing token or wrong credentials, `403` invalid or expired token, `404` not found or flag off, `409` email already registered, `429` too many attempts |
| 5xx | Something failed on the server side | `500` server or database error, `502` an outside service (Ticketmaster, ZIP lookup) failed |

The client treats `401` and `403` from saved-event requests as "signed out": it clears the stored token and shows the signed-out view.

### Endpoint summary

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | None | Server and database health check |
| GET | `/api/events/search` | None | Search Ticketmaster events |
| GET | `/api/events/:id` | None | One event's full details |
| GET | `/api/events/saved` | JWT | List the user's saved events |
| POST | `/api/events/saved` | JWT | Save an event |
| DELETE | `/api/events/saved/:eventId` | JWT | Unsave one event |
| DELETE | `/api/events/saved` | JWT | Unsave several events |
| POST | `/api/auth/register` | None | Create an account |
| POST | `/api/auth/login` | None | Log in with email and password |
| POST | `/api/auth/google` | None | Log in or sign up with Google |
| POST | `/api/auth/forgot-password` | None | Request a reset link (rate limited) |
| POST | `/api/auth/reset-password` | None | Set a new password with a reset token (rate limited) |
| GET | `/api/onboarding/preferences` | Flag + JWT | Get the user's preferences |
| POST | `/api/onboarding/preferences` | Flag + JWT | Create or replace preferences |
| GET | `/api/flags` | None | Public feature flags |
| GET | `/api/metrics` | None | In-memory call and login counters |

---

### Health

#### `GET /api/health`

Runs `SELECT NOW()` against the database.

`200 OK`
```json
{ "status": "ok", "timestamp": "2026-12-09T13:00:00.000Z", "database": "connected", "dbTime": "2026-12-09T13:00:00.123Z" }
```
`500` when the database cannot be reached: `{ "status": "error", "database": "disconnected", "message": "..." }`

---

### Events

#### `GET /api/events/search`

Searches the Ticketmaster Discovery API. Browsing never reads or writes the database. Send **either** `lat` + `lng` (browser location) **or** `city` + `stateCode`.

| Query parameter | Description | Default |
|---|---|---|
| `lat`, `lng` | Search center. Converted to a geohash for Ticketmaster | none |
| `radius` | Miles around `lat`/`lng` (the client offers 10, 25, 50) | `25` when `lat`/`lng` are sent |
| `city`, `stateCode` | City name and two-letter state code | none |
| `keyword` | Free-text search | none |
| `classificationName` | Ticketmaster segment, e.g. `Music`, `Sports`, `Arts & Theatre`, `Miscellaneous` | none |
| `venueId` | Ticketmaster venue id | none |
| `startDateTime`, `endDateTime` | Range in `YYYY-MM-DDTHH:mm:ssZ` format | none |
| `sort` | `date,asc`, `relevance,desc`, etc. | `date,asc` |
| `size` | Results per page | `20` |
| `page` | Page number, starting at 0 | `0` |

Example: `GET /api/events/search?lat=32.93&lng=-96.46&radius=25&classificationName=Music&size=9&page=0`

`200 OK`
```json
{
  "events": [ { "...": "event object, see below" } ],
  "totalElements": 134,
  "totalPages": 15,
  "page": 0
}
```

Errors: `400` if `lat`/`lng` are not valid coordinates; `502` if Ticketmaster fails or times out:
```json
{ "error": "Failed to fetch events from Ticketmaster", "message": "Ticketmaster API timed out after 8000 ms" }
```

#### `GET /api/events/:id`

Returns one event by its Ticketmaster id. Used by the event details panel.

`200 OK`: an event object. Errors: `404` `{ "error": "Event not found", "message": "..." }` or `502` `{ "error": "Failed to fetch event details", "message": "..." }`.

#### The event object

The server reshapes Ticketmaster's nested data into this flat shape and adds `price_label`:

```json
{
  "ticketmaster_id": "vvG1zZ9...",
  "name": "Dallas Jazz Night",
  "description": "Live jazz on the patio",
  "url": "https://www.ticketmaster.com/...",
  "image_url": "https://s1.ticketm.net/...jpg",
  "start_date": "2026-12-12",
  "start_time": "19:30:00",
  "status": "onsale",
  "price_min": null,
  "price_max": null,
  "currency": null,
  "category": "Music",
  "genre": "Jazz",
  "please_note": null,
  "ticket_limit": "There is an 8 ticket limit for this event.",
  "age_restricted": false,
  "sales_start": "2026-10-01T15:00:00Z",
  "sales_end": "2026-12-13T01:30:00Z",
  "seatmap_url": "https://maps.ticketmaster.com/...",
  "promoter": "LIVE NATION MUSIC",
  "venue": {
    "name": "The Blue Room",
    "city": "Dallas",
    "state": "TX",
    "address": "123 Main St",
    "postal_code": "75201",
    "latitude": "32.78",
    "longitude": "-96.80",
    "ticketmaster_venue_id": "KovZpZA..."
  },
  "price_label": "See Price on Official Seller"
}
```

Notes:
- `image_url` is the first image at least 500px wide, or the first image.
- Ticketmaster's `"Undefined"` category or genre is returned as `null`.
- `price_min` keeps `0` for free events (it is only `null` when missing).
- `venue` is `null` when Ticketmaster sends no venue.

---

### Saved Events (JWT required)

All saved-event routes return `401 { "error": "Access denied. No token provided." }` without a token and `403 { "error": "Invalid or expired token." }` for a bad or expired one.

#### `GET /api/events/saved`

`200 OK`: the user's saved events, newest save first. Each row has every column of the `events` table (including the database `id`), the venue's columns flattened, and `saved_at`.

```json
{
  "saved_events": [
    {
      "id": 12,
      "ticketmaster_id": "vvG1zZ9...",
      "name": "Dallas Jazz Night",
      "start_date": "2026-12-12T06:00:00.000Z",
      "start_time": "19:30:00",
      "category": "Music",
      "genre": "Jazz",
      "venue_id": 4,
      "venue_name": "The Blue Room",
      "venue_city": "Dallas",
      "venue_state": "TX",
      "venue_address": "123 Main St",
      "venue_latitude": 32.78,
      "venue_longitude": -96.8,
      "saved_at": "2026-12-01T18:22:10.000Z"
    }
  ]
}
```

#### `POST /api/events/saved`

Saves an event. The body is an event object as returned by search (the client removes `price_label` first). In one transaction the server upserts the venue (by `ticketmaster_venue_id`), upserts the event (by `ticketmaster_id`) and links it to the user. Saving the same event twice is not an error.

```json
{ "event": { "ticketmaster_id": "vvG1zZ9...", "name": "Dallas Jazz Night", "start_date": "2026-12-12", "venue": { "ticketmaster_venue_id": "KovZpZA...", "name": "The Blue Room" } } }
```

`201 Created`: `{ "message": "Event saved", "event_id": 12 }` (`event_id` is the database id)
Errors: `400` `{ "error": "Event data with ticketmaster_id is required" }`; `500` `{ "error": "Failed to save event" }`.

#### `DELETE /api/events/saved/:eventId`

Unsaves one event. `:eventId` is the **database id** from `GET /api/events/saved`, not the Ticketmaster id.

`200 OK`: `{ "message": "Event unsaved" }`. Errors: `404` `{ "error": "Saved event not found" }`; `500`.

#### `DELETE /api/events/saved`

Unsaves several events at once (used by "Clear past events"). Only the signed-in user's own rows are removed.

```json
{ "eventIds": [12, 15] }
```

Rules: a non-empty array of positive whole numbers, at most 200.
`200 OK`: `{ "message": "Events unsaved", "removed": 2 }`. Errors: `400` with an array of messages, e.g. `{ "error": ["eventIds must only contain positive whole numbers"] }`.

---

### Auth

#### `POST /api/auth/register`

```json
{ "email": "cj@example.com", "password": "Example!Pass1" }
```

Rules: a valid email of at most 255 characters; a password of 8 to 128 characters with at least one uppercase letter and one special character. The email is trimmed and lowercased.

`201 Created`
```json
{ "message": "Account created successfully", "token": "<jwt>", "user": { "id": 7, "email": "cj@example.com" } }
```
Errors: `400` `{ "error": ["Password must contain at least one uppercase letter"] }`; `409` `{ "error": "An account with this email already exists" }`; `500`.

#### `POST /api/auth/login`

```json
{ "email": "cj@example.com", "password": "Example!Pass1" }
```

`200 OK`: `{ "message": "Login successful", "token": "<jwt>", "user": { "id": 7, "email": "cj@example.com" } }`
Errors: `400` missing fields; `401` `{ "error": "Invalid email or password" }` (same message for an unknown email or a wrong password); `401` `{ "error": "This account uses Google sign-in" }`; `500`.

#### `POST /api/auth/google`

The client's Google button returns an ID token ("credential"). The server verifies it with Google against `GOOGLE_CLIENT_ID`, then finds the user by email or creates one. An existing email/password account is linked to Google and keeps its password.

```json
{ "credential": "<Google ID token>" }
```

`200 OK`: `{ "message": "Google sign-in successful", "token": "<jwt>", "user": { "id": 7, "email": "cj@example.com", "avatarUrl": "https://..." } }`
Errors: `400` `{ "error": "Google credential is required" }`; `401` `{ "error": "Invalid Google credential" }`.

#### `POST /api/auth/forgot-password`

```json
{ "email": "cj@example.com" }
```

Always returns the same answer whether or not the email has an account, so the endpoint cannot be used to find out who is registered:

`200 OK`: `{ "message": "If an account exists for that email, we sent a password reset link." }`

For an account that only signs in with Google, it returns `200` `{ "googleOnly": true, "message": "This account signs in with Google. Use \"Sign in with Google\" on the sign in page." }`.
Errors: `400` `{ "error": "Email is required" }`; `429` (see rate limits).

How reset links work:
- The token is 32 random bytes (hex). Only its SHA-256 hash is stored.
- Links expire after **1 hour**. Requesting a new link cancels older unused ones.
- The link is `CLIENT_URL/reset-password?token=...`. Without `RESEND_API_KEY`, it is printed to the server log instead of emailed.

#### `POST /api/auth/reset-password`

```json
{ "token": "<token from the link>", "password": "NewExample!Pass2" }
```

The token is checked and marked used in a single SQL statement, so the same link cannot succeed twice. After a successful reset, all of the user's other unused links stop working.

`200 OK`: `{ "message": "Password updated. You can now sign in." }`
Errors: `400` `{ "error": ["This reset link is invalid or has expired"] }` or password rule messages; `429`; `500`.

#### Rate limits

Per IP address, in a 15-minute window: **5** forgot-password requests and **10** reset attempts. Over the limit, the server returns `429` `{ "error": "Too many attempts. Please try again in a few minutes." }` with a `Retry-After` header in seconds.

---

### Onboarding Preferences (feature flag + JWT required)

While the `onboarding` flag is off, every route here returns `404 { "error": "Not found" }`, checked before authentication. With the flag on, the usual `401`/`403` token errors apply.

#### `GET /api/onboarding/preferences`

`200 OK`: `{ "preferences": { "zip": "75189", "lat": 32.97, "lng": -96.33, "place": "Royse City, TX", "radius": 25, "categories": ["music", "food"] } }`, or `{ "preferences": null }` if none are saved.

#### `POST /api/onboarding/preferences`

Creates or replaces the user's preferences.

```json
{ "zip": "75189", "radius": 25, "categories": ["music", "food"] }
```

Rules: a 5-digit ZIP; `radius` of 10, 25 or 50; at least one of `music`, `arts`, `food`, `community`, `sports` (duplicates removed). The server looks up the ZIP's coordinates with Zippopotam.us, because Ticketmaster only applies a radius to coordinates.

`200 OK`: `{ "preferences": { ... } }` (same shape as GET)
Errors: `400` `{ "error": "Enter a 5-digit ZIP code" }` (or the radius/category message); `400` `{ "error": "We couldn't find that ZIP code" }`; `502` when the ZIP service is down; `500`.

---

### Flags and Metrics

#### `GET /api/flags`
`200 OK`: `{ "onboarding": true }`. The client reads this once per page load.

#### `GET /api/metrics`
`200 OK`: counters since the last server restart.
```json
{
  "ticketmasterCalls": 42, "ticketmasterFailures": 1,
  "loginAttempts": 10, "loginSuccesses": 8, "loginFailures": 2, "loginErrors": 0, "lastLoginDurationMs": 71,
  "googleLoginAttempts": 3, "googleLoginSuccesses": 3, "googleLoginFailures": 0, "googleLoginErrors": 0, "lastGoogleLoginDurationMs": 140
}
```

---

## API Design Notes

### Resources and URL structure

| Resource | Endpoints |
|---|---|
| Events | `/api/events/search`, `/api/events/:id` |
| Saved events | `/api/events/saved`, `/api/events/saved/:eventId` |
| Auth | `/api/auth/register`, `/api/auth/login`, `/api/auth/google`, `/api/auth/forgot-password`, `/api/auth/reset-password` |
| Preferences | `/api/onboarding/preferences` |

URLs are lowercase, grouped by feature under `/api`, and use hyphens for multi-word names. Because `/api/events/saved` and `/api/events/:id` share a path position, the saved router is mounted before the events router in `index.js`.

### CRUD to HTTP methods

| CRUD | Method | Endpoints |
|---|---|---|
| Create | POST | `POST /api/auth/register`, `POST /api/events/saved` |
| Read | GET | `GET /api/events/search`, `GET /api/events/:id`, `GET /api/events/saved`, `GET /api/onboarding/preferences` |
| Update | POST | `POST /api/onboarding/preferences`, `POST /api/auth/reset-password` |
| Delete | DELETE | `DELETE /api/events/saved/:eventId`, `DELETE /api/events/saved` |

Departures from the typical mapping:
- **POST for updates.** Saving preferences creates them the first time and replaces them after that. PUT would be the more standard choice.
- **DELETE with a body.** Bulk unsave sends ids in the request body so "Clear past events" is one request.
- **Action-style auth URLs.** `/login`, `/register` and `/forgot-password` describe actions, which is the common convention for auth endpoints.

### State management

- **Stateless API:** no server sessions. Signed-in requests carry a JWT; searches carry location, filters, sort and page number in the query string.
- **Client state:** the token, user info and chosen location live in the browser's `localStorage`.
- **Persistent data:** users, saved events, venues, preferences, reset tokens and feature flags live in Postgres.
- **In-memory server state:** the password-reset rate limiters, Ticketmaster request spacing, the in-flight request map, the optional search cache and the metrics counters. This keeps the project simple, but it resets on restart and assumes a single server instance.

### Synchronous vs. asynchronous

- Every endpoint is **synchronous** from the client's point of view: the client waits for one complete response. For example, `GET /api/events/search` waits for Ticketmaster before responding.
- The **daily cleanup job** (`services/cleanup.js`) is the only background work. It starts with the server and repeats every 24 hours with no request triggering it.
- The route handlers use JavaScript's `async`/`await`, which lets the server handle other requests while waiting. That is separate from async API design.
- `POST /api/auth/forgot-password` waits for the email step before responding. Today that step only logs the link; once real emails are sent, it is the first candidate to move to the background.

---

## External Services

### Ticketmaster Discovery API (`services/ticketmaster.js`)

All Ticketmaster calls go through this one service.

| Behavior | Detail |
|---|---|
| Timeout | Each request is abandoned after 8 seconds (`TICKETMASTER_TIMEOUT_MS`) |
| Request spacing | Requests start at least 250 ms apart (`TICKETMASTER_MIN_INTERVAL_MS`), because Ticketmaster allows about 5 requests per second and the dashboard sends several searches at once |
| 429 retries | Up to 2 retries, waiting for `Retry-After` when sent, otherwise 500 ms then 1000 ms (capped at 5 s) |
| Duplicate requests | Identical requests running at the same moment share one call (for example, React's double render in development) |
| Search cache | Optional 5-minute cache behind `FEATURE_EVENT_CACHE` (off by default) |
| Logging | Failures are logged as JSON without the URL, because the URL contains the API key |

### Others

| Service | Called from | Purpose |
|---|---|---|
| Google Identity | Client (button) and server (`verifyIdToken`) | Google sign-in |
| OpenStreetMap Nominatim | Client (`useUserLocation`) | Turns coordinates (rounded to about 1 km) into a city name for the location pill |
| Zippopotam.us | Server (`services/zip.js`) | Turns a preferences ZIP code into coordinates |
| Resend | Server (`services/email.js`) | Password reset emails; optional |

### Category mapping

Ticketmaster has no food segment, so Food & Culture uses a keyword search.

| Category id | Label | Ticketmaster parameter |
|---|---|---|
| `music` | Music & Nightlife | `classificationName=Music` |
| `arts` | Arts & Culture | `classificationName=Arts & Theatre` |
| `food` | Food & Culture | `keyword=food` |
| `community` | Community | `classificationName=Miscellaneous` |
| `sports` | Active & Sports | `classificationName=Sports` |

---

## Data Model

Six tables in Supabase Postgres. The SQL for the four base tables is not in the repo yet; the columns below are the ones the code reads and writes. The other two tables come from the migrations.

```
users ─────────┬──< saved_events >──┬───────── events >──── venues
  │            │                     │
  ├──< password_reset_tokens        (events are stored only when someone saves one)
  └──1 user_preferences

feature_flags (standalone)
```

| Table | Columns used | Notes |
|---|---|---|
| `users` | `id`, `email`, `password_hash`, `auth_provider` (`local` or `google`), `google_id`, `avatar_url`, `created_at` | `password_hash` is empty for Google-only accounts |
| `venues` | `id`, `ticketmaster_venue_id` (unique), `name`, `city`, `state`, `address`, `latitude`, `longitude` | Upserted on save |
| `events` | `id`, `ticketmaster_id` (unique), `name`, `description`, `url`, `image_url`, `start_date`, `start_time`, `status`, `price_min`, `price_max`, `currency`, `category`, `genre`, `venue_id` | Upserted on save |
| `saved_events` | `user_id`, `event_id`, `created_at`; unique on (`user_id`, `event_id`) | Join table between users and events |
| `password_reset_tokens` | `id`, `user_id`, `token_hash` (unique), `expires_at`, `used_at`, `created_at` | `001_password_reset_tokens.sql` |
| `user_preferences` | `user_id` (primary key), `zip`, `lat`, `lng`, `place`, `radius` (10, 25 or 50), `categories` (text array), `updated_at` | `002_onboarding.sql` |
| `feature_flags` | `name` (primary key), `enabled`, `updated_at` | `002_onboarding.sql`, seeded with `onboarding` off |

### Automatic cleanup

When the server starts and then every 24 hours, one transaction:
1. Removes saved events whose event date is more than `CLEANUP_RETENTION_DAYS` days ago (default 30).
2. Removes past events that no user has saved anymore.
3. Removes venues that no event uses.

Rows locked by a save in progress are skipped. Users can also clear their own past saved events from the Saved Events page.

---

## Feature Flags

| Flag | Default | Where it is read | What it does |
|---|---|---|---|
| `onboarding` | off | `feature_flags` table, falling back to `FEATURE_ONBOARDING` | Preferences page, preferences endpoints and "Recommended For You" |
| `FEATURE_EVENT_CACHE` | off | Environment variable | 5-minute Ticketmaster search cache. Work in progress: no size limit or cleanup, and event details are not cached |

Environment flags count as on only when set to exactly `true`.

### Flipping the onboarding flag without a redeploy

The server checks the `onboarding` row in `feature_flags` on every request. Changing `enabled` in the Supabase table editor turns the feature on or off right away; refresh the site to see it. If the row is missing or the database cannot be reached, the server falls back to `FEATURE_ONBOARDING`. The client reads the current value from `GET /api/flags`.

---

## Logging and Metrics

- **Structured logs:** login, Google sign-in and Ticketmaster failures are logged as one JSON line each, for example `{"level":"warn","event":"login_failed","reason":"wrong_password","user_id":7,"duration_ms":64,...}`. Passwords, tokens and email addresses are never logged; users are identified by id.
- **Login reasons:** `missing_fields`, `unknown_email`, `google_account`, `wrong_password` (failures) versus server errors, which are counted separately.
- **Metrics:** `GET /api/metrics` returns counters for Ticketmaster calls and failures, login and Google sign-in attempts, successes, failures and errors, plus the duration of the most recent login of each kind. Counters reset when the server restarts.

---

## Testing

### Strategy

The server is covered by **unit tests** written with Jest: **157 tests in 19 files**, all passing. Each test checks one piece of logic in isolation:

- **Test doubles** replace everything outside the unit: a fake database object (`fakeDb`) stands in for Postgres, and `jest.spyOn(globalThis, 'fetch')` stands in for Ticketmaster, Resend and Zippopotam.us.
- No test needs a live database, API keys or network access, so the suite runs in under a second and runs in CI on every push.
- Services take their dependencies as parameters (`db`, `fetchFn`, `verify`, `sendEmail`, `now`), which is what makes them testable this way.

There are **no integration tests yet**: no test starts the Express app and sends real HTTP requests through routes, middleware and a database. The client is checked by ESLint and a production build, without component tests.

### Test suites

| File | Tests | What it covers |
|---|---|---|
| `services/ticketmaster.test.js` | 10 | Event formatting, empty results, missing venue, API errors, image width boundary (499 vs. 500 px), free-event price of 0, URL building, paging defaults |
| `services/ticketmaster.hw6.test.js` | 3 | Functional test for `getEventById`; non-functional reliability tests: fails clearly in under 500 ms when Ticketmaster is down, gives up when it is too slow |
| `services/ticketmaster.ratelimit.test.js` | 12 | Request spacing, 429 retries and `Retry-After`, sharing duplicate in-flight requests |
| `services/ticketmaster.cache.test.js` | 3 | Search cache on and off behind `FEATURE_EVENT_CACHE` |
| `services/ticketmaster.classification.test.js` | 3 | Hiding Ticketmaster's `"Undefined"` category and genre |
| `services/login.test.js` | 8 | Password login outcomes, logs and metrics |
| `services/googleLogin.test.js` | 7 | Google sign-in outcomes, logs and metrics |
| `services/passwordReset.test.js` | 14 | Reset requests, Google-only accounts, token hashing, single use, expiry, cancelling old links |
| `services/email.test.js` | 4 | Console fallback without an API key, Resend request, Resend errors |
| `services/cleanup.test.js` | 15 | Cleanup order and transaction, rollback, retention setting, scheduling |
| `services/preferences.test.js` | 3 | Loading and saving preferences |
| `services/zip.test.js` | 4 | ZIP found, not found, service errors |
| `utils/validation.test.js` | 15 | Registration rules and bulk-unsave ids, including boundaries (7 vs. 8 characters, 200 vs. 201 ids, id 0) |
| `utils/validatePassword.test.js` | 4 | Shared password rules for registration and reset |
| `utils/onboarding.test.js` | 24 | Flag lookup and fallback, preference validation |
| `utils/resetToken.test.js` | 11 | Token generation, hashing, expiry boundary |
| `utils/rateLimit.test.js` | 5 | Limits, window reset, separate keys |
| `utils/geohash.test.js` | 7 | Coordinate encoding, boundary coordinates and invalid input |
| `utils/formatPrice.test.js` | 5 | Price labels (built with TDD) |

### Techniques used

- **Equivalence partitioning:** one representative test per input group, such as a response with events, a response with none, and an error response.
- **Boundary value analysis:** tests at the edges, such as 7 and 8 password characters, 499 and 500 px images, 200 and 201 ids, and a price of exactly 0.
- **Test-driven development:** `formatPriceLabel` was built in red/green steps (see commits from October 17, 2026, such as "RED: test that a price of 0 shows "Free"" followed by "GREEN: return "Free" when price_min is 0").
- **Functional and non-functional tests:** `ticketmaster.hw6.test.js` checks both correct output and reliability under failure and slowness.
- **Fake time:** password reset and cleanup tests pass a fixed `now` so expiry is tested exactly.

### Bug caught by a test

`formatEvent` originally used `|| null` for prices. JavaScript treats `0` as false, so a free event's price of `0` became `null` and the event looked unpriced. The boundary test "keeps a minimum price of 0 for a free event" caught it, and the fix was `?? null`, which only replaces missing values (commit `397fdfa`).

### Running the tests

```bash
cd server && npm test                       # all server tests
cd server && npm test -- ticketmaster       # only files matching "ticketmaster"
cd client && npm run lint && npm run build  # client checks
```

`server/jest.setup.js` sets `TICKETMASTER_MIN_INTERVAL_MS=0` so tests are not slowed by request spacing; the rate limit tests set their own value.

### Coursework branches

| Branch | Work | Merged into main |
|---|---|---|
| `week10-matrix` | CI build matrix running server tests on Node 22 and 24 | No |
| `week11-ci` | Client lint and build job in CI, and the `FEATURE_EVENT_CACHE` flag | Yes |
| `hw9-onboarding-flag` | Onboarding feature flag and preference validation | Yes |
| `hw10-onboarding-preferences` | Preferences page, `feature_flags` table and Recommended For You | Yes |
| `hw11-login-telemetry` | Login and Google sign-in logging and metrics | Not yet |
| `week14-activity` | AI-generated tests for `formatPriceLabel` | No |

---

## Continuous Integration

`.github/workflows/ci.yml` runs on every push with two jobs:

| Job | Steps |
|---|---|
| `test` (server) | Checkout, Node 24, `npm install`, `npm test` |
| `client` | Checkout, Node 24, `npm ci`, `npm run lint`, `npm run build` |

A failing test, lint error or build error fails the run.

---

## Getting Started

### Prerequisites

- Node.js 24 (the version CI uses)
- A Supabase project with the base tables (`users`, `venues`, `events`, `saved_events`); see [Data Model](#data-model)
- A Ticketmaster API key from [developer.ticketmaster.com](https://developer.ticketmaster.com)
- A Google OAuth client ID with `http://localhost:5173` as an authorized JavaScript origin

### Database setup

After creating the base tables, run these once each, in order, in the Supabase SQL editor:

1. `server/migrations/001_password_reset_tokens.sql`
2. `server/migrations/002_onboarding.sql`

### Server

```bash
cd server
npm install
npm run dev        # nodemon on http://localhost:3000
```

Create `server/.env`:

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | Supabase Postgres connection string |
| `TICKETMASTER_API_KEY` | Yes | Ticketmaster Discovery API key |
| `JWT_SECRET` | Yes | Secret for signing JWTs |
| `GOOGLE_CLIENT_ID` | Yes | Google OAuth client ID (must match the client's) |
| `CLIENT_URL` | For reset links | Client URL used in reset emails; default `http://localhost:5173` |
| `RESEND_API_KEY` | No | Sends reset emails; without it, links print to the server log |
| `EMAIL_FROM` | No | Sender, e.g. `HeyCiti <noreply@yourdomain.com>`; default is Resend's test sender, which only delivers to your own Resend account email |
| `PORT` | No | Default `3000` |
| `CLEANUP_RETENTION_DAYS` | No | Days to keep past saved events; default `30` |
| `TICKETMASTER_TIMEOUT_MS` | No | Default `8000` |
| `TICKETMASTER_MIN_INTERVAL_MS` | No | Gap between Ticketmaster requests; default `250`, `0` turns spacing off |
| `FEATURE_ONBOARDING` | No | `true` to turn onboarding on when the database flag row is missing |
| `FEATURE_EVENT_CACHE` | No | `true` to turn on the search cache |

### Client

```bash
cd client
npm install
npm run dev        # http://localhost:5173
```

Create `client/.env`:

| Variable | Required | Purpose |
|---|---|---|
| `VITE_GOOGLE_CLIENT_ID` | Yes | Google OAuth client ID |
| `VITE_API_URL` | Only when the server is not at `http://localhost:3000` | Server URL, with `https://` and no trailing slash |

`.env` files are ignored by Git.

---

## Deployment

The client and server run as two Railway services from this repository.

1. Create a service for each folder and set its root directory (`/server` and `/client`).
2. On the **server** service, set the server variables above, with `CLIENT_URL` set to the client's Railway URL.
3. On the **client** service, set `VITE_API_URL` to the server's Railway URL and `VITE_GOOGLE_CLIENT_ID`. Vite reads these at build time, so rebuild after changing them.
4. Add the client's URL to the Google OAuth client's authorized JavaScript origins.
5. Without `RESEND_API_KEY`, password reset links appear in the server's deploy logs.

The app currently runs on Railway-generated domains; the `heyciti` domain is reserved for later.

---

## Design Decisions and Tradeoffs

| Decision | Why | Tradeoff |
|---|---|---|
| Modular monolith backend | One deployment is manageable for a solo developer, and modules keep the code organized and testable | Parts cannot be deployed or scaled separately |
| Browse straight from Ticketmaster; store events only when saved | No sync job, and results are always current | Every page view calls Ticketmaster, so the server must manage its rate limit |
| All Ticketmaster calls in one service | Rate limiting, retries, timeouts and formatting live in one place | That service is a single point to get right |
| Stateless JWT auth | No session table; any request can be verified on its own | Tokens cannot be revoked; signing out only deletes the token from the browser |
| In-memory rate limits, cache and metrics | Simple, with no extra infrastructure such as Redis | Reset on restart and only correct with one server instance |
| Feature flag stored in the database | Turn onboarding on or off without a redeploy | One extra query per onboarding request |
| Dependencies passed into services | Services can be unit tested with fakes | Slightly more parameters to pass |

---

## Known Limitations and Future Work

- **Saved events coupling:** the client sends the full event object when saving, so it depends on the database's column layout, and the server trusts that data. A cleaner design would move saved events to `/api/users/me/saved-events`, have the client send only the Ticketmaster id, and let the server fetch the details itself.
- **Mixed ids:** unsaving uses the database id while the rest of the client uses Ticketmaster ids.
- **API specification:** the API is documented by hand in this README. An OpenAPI spec would let documentation and contract tests come from one source.
- **Integration tests:** routes, middleware and SQL are not tested together.
- **Preferences method:** saving preferences should use PUT.
- **Rate limiting behind a proxy:** the server does not set Express's `trust proxy`, so on Railway the per-IP limits may see every user as the proxy's address.
- **CORS** allows any origin, and `/api/metrics` is public.
- **Token status code:** an invalid or expired token returns `403`; `401` is the usual convention.
- **Base table SQL** for `users`, `venues`, `events` and `saved_events` is not in the repo yet.
- **Async email:** once real emails are sent, password reset emails should be sent in the background, and features like event reminder emails would need scheduled background jobs.
- **Scaling:** running more than one server instance would require moving rate limits, request spacing, the cache and metrics to a shared store such as Redis.

---

## License

This project is part of college coursework and is not licensed for redistribution.
