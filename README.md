# HeyCiti

A local event discovery app that helps users find things to do near them. Browse events by category, view details, and save the ones you're interested in.

## Architecture

A monorepo holding a client-server application: a React client calls a modular monolithic Express backend over REST. The backend is one process with one shared Postgres connection pool.

## Tech Stack

- **Frontend:** React, React Router, Vite (plain JavaScript)
- **Backend:** Node.js / Express (ES modules)
- **Database:** PostgreSQL (Supabase)
- **Events API:** Ticketmaster Discovery API
- **Location:** Browser geolocation, OpenStreetMap Nominatim (city name), Zippopotam.us (ZIP lookup)
- **Auth:** JWT + bcrypt, Google sign-in
- **Email:** Resend (password reset)
- **Testing and CI:** Jest, ESLint, GitHub Actions
- **Hosting:** Railway (separate client and server services)

## Features

- Search events by keyword near your current location or a city you enter (10, 25 or 50 mile radius with location on)
- Browse by category: Music & Nightlife, Arts & Culture, Food & Culture, Community, Active & Sports
- See popular events and top venues in your area
- Filter by date: today, this weekend, next 30 days, or a custom range
- View event details in a side panel, get directions, and link out to Ticketmaster for tickets
- Browse without an account; sign in to save and unsave events
- See upcoming and past saved events, and clear past ones
- Sign up and log in with email/password or Google
- Reset a forgotten password
- Set preferences and get "Recommended For You" events (behind a feature flag)

Ticketmaster's Discovery API generally returns no price data, so events usually show "See Price on Official Seller".

## API Endpoints

### Health
- `GET /api/health` - Server and database health check

### Events
- `GET /api/events/search` - Search events via Ticketmaster (supports keyword, city, stateCode, lat, lng, radius, classificationName, venueId, startDateTime, endDateTime, sort, size, page)
- `GET /api/events/:id` - Get a single event's details by Ticketmaster ID

### Saved Events (sign-in required)
- `POST /api/events/saved` - Save an event
- `GET /api/events/saved` - List the signed-in user's saved events
- `DELETE /api/events/saved/:eventId` - Unsave one event
- `DELETE /api/events/saved` - Unsave several events at once (JSON body: `{ "eventIds": [12, 15] }`)

### Auth
- `POST /api/auth/register` - Create a new account (email + password; at least 8 characters with one uppercase letter and one special character)
- `POST /api/auth/login` - Log in and receive a JWT token
- `POST /api/auth/google` - Sign in with a Google credential
- `POST /api/auth/forgot-password` - Email a password reset link (same response whether or not the email has an account)
- `POST /api/auth/reset-password` - Set a new password using the token from the reset email

Per IP address, every 15 minutes: 5 forgot-password requests and 10 reset attempts.

### Onboarding (sign-in required, returns 404 while the flag is off)
- `GET /api/onboarding/preferences` - Get the signed-in user's preferences
- `POST /api/onboarding/preferences` - Save preferences (JSON body: `{ "zip": "75189", "radius": 25, "categories": ["music", "food"] }`)

### Flags and Metrics
- `GET /api/flags` - Current public feature flags
- `GET /api/metrics` - Ticketmaster call and failure counts since the last restart

## Project Structure

```
.github/workflows/ci.yml   # Server tests, client lint and build
server/
  migrations/              # SQL to run in Supabase
  src/
    index.js               # Express app entry point
    db.js                  # Postgres connection pool
    routes/                # health, auth, events, saved events, onboarding
    services/              # Ticketmaster, email, password reset, preferences, ZIP lookup, cleanup
    utils/                 # Validation, rate limiting, telemetry and other helpers
    middleware/auth.js     # JWT authentication
client/
  src/
    App.jsx                # Routes
    api.js                 # Backend fetch wrapper
    pages/                 # Dashboard, category, saved, preferences and auth pages
    components/            # Header, carousels, event cards and panel, location picker
    hooks/                 # Location, saved events, flags, preferences
    utils/                 # Categories, dates, event helpers
```

## Getting Started

### Prerequisites

- Node.js 24 (the version CI uses)
- A Supabase project with the base tables (`users`, `venues`, `events`, `saved_events`). The SQL for these is not in the repo yet.
- A Google OAuth client ID with `http://localhost:5173` as an authorized JavaScript origin
- A Ticketmaster API key ([developer.ticketmaster.com](https://developer.ticketmaster.com))

### Database Setup

After creating the base tables, run these once each, in order, in the Supabase SQL editor:

1. `server/migrations/001_password_reset_tokens.sql`
2. `server/migrations/002_onboarding.sql`

### Server Setup

```bash
cd server
npm install
```

Create a `.env` file in the `server/` directory with:

```
DATABASE_URL=your_supabase_connection_string
TICKETMASTER_API_KEY=your_ticketmaster_key
JWT_SECRET=your_secret_key
GOOGLE_CLIENT_ID=your_google_oauth_client_id
```

Optional, for password reset emails:

```
CLIENT_URL=http://localhost:5173
RESEND_API_KEY=your_resend_key
EMAIL_FROM=HeyCiti <noreply@yourdomain.com>
```

Without `RESEND_API_KEY`, the reset link is printed in the server terminal instead of emailed. Without `EMAIL_FROM`, emails come from Resend's test sender, which only delivers to your own Resend account email until your domain is verified.

Optional setting:

```
CLEANUP_RETENTION_DAYS=30
PORT=3000
TICKETMASTER_TIMEOUT_MS=milliseconds_before_a_request_is_abandoned
TICKETMASTER_MIN_INTERVAL_MS=minimum_gap_between_requests
```

### Automatic cleanup

When the server starts, and then every 24 hours, it removes saved events whose event date is more than `CLEANUP_RETENTION_DAYS` days ago (30 by default). It also removes past events that no user has saved anymore and venues that no event uses. Users can also clear their own past events from the Saved Events page.

Start the development server:

```bash
npm run dev
```

### Client Setup

In a second terminal:

```bash
cd client
npm install
```

Create a `.env` file in the `client/` directory with:

```
VITE_GOOGLE_CLIENT_ID=your_google_oauth_client_id
```

`VITE_API_URL` is only needed when the server is not at `http://localhost:3000`.

```bash
npm run dev
```

The app runs at `http://localhost:5173`.

## Testing

```bash
cd server && npm test
cd client && npm run lint && npm run build
```

GitHub Actions runs these on every push.

## Deployment

The client and server run as separate Railway services. Set the server variables above on the server service, with `CLIENT_URL` set to the client's URL. Set `VITE_API_URL` (the server's URL) and `VITE_GOOGLE_CLIENT_ID` on the client service. Vite reads these at build time, so rebuild after changing them.

- Set each service's root directory (`/server` and `/client`).
- Include `https://` in `VITE_API_URL` and leave off the trailing slash.
- Add the client's URL to the Google OAuth client's authorized JavaScript origins.
- Without `RESEND_API_KEY`, password reset links appear in the server's deploy logs.

## Feature Flags

Flags are set with environment variables in `server/.env`, where anything other than `true` counts as off. The onboarding flag can also be set in the database, which takes priority (see below).

| Flag | Default | What it does |
|---|---|---|
| `FEATURE_EVENT_CACHE` | off | Reuses identical Ticketmaster search results for 5 minutes instead of calling the API again. Work in progress: no size limit or cleanup yet. |
| `FEATURE_ONBOARDING` | off | Signed-in users set a home ZIP code, travel radius and favorite categories on `/preferences`, and the dashboard shows a "Recommended For You" section. Can be flipped at runtime (see below). |

### Flipping the onboarding flag without a redeploy

The `002_onboarding.sql` migration creates the `user_preferences` table and a `feature_flags` table with an `onboarding` row (off).

The server checks that row on every request, so changing `enabled` in the Supabase table editor turns the feature on or off right away. Refresh the site to see the change; nothing is rebuilt or restarted. If the row is missing or the database can't be reached, the server falls back to `FEATURE_ONBOARDING` in `server/.env`. The client reads the current value from `GET /api/flags`.

## License

This project is part of a college coursework assignment and is not licensed for redistribution.
