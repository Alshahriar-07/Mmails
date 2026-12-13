# Mmails

![Mmails app icon](assets/icon.png)

**A modern, conversation-first Gmail client.**

Mmails brings email conversations, focused organisation,
verification-code access, and everyday Gmail workflows into one clean
interface.

**Built by [Eagox Studio](https://eagoxstudio.vercel.app/)**\
**Creator:** Md. Al Shahriar Sowan

------------------------------------------------------------------------

## Overview

Mmails is a Gmail-connected email management platform that brings
conversations, important messages, verification codes, and everyday
email actions into one focused interface.

Instead of treating your inbox as an endless list, Mmails organises
messages into conversations and practical categories. Connect Gmail,
find what matters, read safely, and compose or reply without constantly
switching between tools.

> **Project status:** Functional MVP. The application, database schema,
> migrations, unit tests, and authenticated API smoke suite have been
> implemented and verified against MySQL 8.4. PostgreSQL/Supabase support
> and manual deployment configuration have been prepared. Live Gmail account consent
> and end-to-end Gmail operations still need to be tested by the project
> owner with a real Google test account.

## Features

### Inbox and organisation

-   **Conversation-first inbox** --- messages are grouped by Gmail
    thread ID.
-   **Automatic categories** --- Inbox, Auth, Channels, GitHub, and
    Others.
-   **Separate Updates feed** for social and promotional-style updates.
-   **Custom rules and corrections** --- create, order, disable, test,
    and apply rules.
-   **Explainable organisation** --- see why a conversation was placed
    in a category.
-   **Undo support** for the most recent manual move.

### Gmail workflow

-   Google OAuth 2.0 sign-in with state validation and PKCE.
-   Initial sync of recent mail, incremental sync using Gmail History
    API, and on-demand older mail.
-   Read, archive, trash, star, search, reply, reply-all, and forward.
-   Compose with To, Cc, Bcc, attachments, and Gmail draft autosave.
-   Six-second Undo Send window and idempotent send handling.
-   Manual sync and visible sync status.

### OTP and verification codes

-   Detects likely verification codes using confidence-based matching.
-   Recent, high-confidence codes can appear in a copyable popup.
-   Uncertain matches remain in the Auth category without a popup.
-   Code values are extracted in memory only: they are not stored in the
    database, logs, notifications, or analytics.

### Reading and personalisation

-   Email HTML is sanitised and rendered in a sandboxed iframe.
-   Remote images are blocked by default and can be enabled by the user.
-   Light, dark, and system themes.
-   Accent, text size, density, page size, category visibility, and OTP
    preferences.
-   Responsive desktop, tablet, and mobile layouts.
-   Reduced-motion support and touch-friendly mobile controls.

## Local-first web storage

Browsed conversation lists, opened conversations and drafts are cached in the
browser's IndexedDB (`mmails-local`). Mailbox actions made while offline are held
in an outbox and replayed against Gmail on reconnect, in order and without
duplicate sends. Gmail stays the source of truth; the cache is rebuildable and
can be cleared or exported from Settings.

IndexedDB on the web is **not** encrypted. Clearing browser data removes the
cache. The Android build uses an encrypted SQLite database protected by the
Android Keystore instead; see `android/README.md`.

## Bundled sender icons

557 brand marks ship with the app as local SVGs (`client/public/icons/brands`,
source simple-icons, CC0-1.0). Sender icons are matched on the device against
trusted domains only: `github.com` and its subdomains resolve to GitHub,
`github.com.attacker.example` does not. No domain, address or message is sent
anywhere to fetch an icon, and unknown senders get an initials avatar.

```bash
npm run icons:build    # regenerate assets and the registry
npm run icons:verify   # independent inventory check
```

Attribution and trademark notes: `docs/engineering/icon-attribution.md`.

## Architecture

``` text
                    ┌──────────────────────┐
                    │      Gmail API      │
                    └──────────┬───────────┘
                               │ OAuth 2.0
                               │
┌────────────────────┐   ┌─────▼──────────────┐
│   React Web App    │◄─►│  Node.js / Express │
│ React + TypeScript │   │    REST API        │
│ Vite + Tailwind    │   │    TypeScript      │
└────────────────────┘   └─────────┬──────────┘
                                   │
                         ┌─────────▼──────────┐
                         │  MySQL 8 / PostgreSQL│
                         │  Metadata + state  │
                         └────────────────────┘
```

  Layer              Technology
  ------------------ -------------------------------------
  Web client         React, TypeScript, Vite
  UI                 Tailwind CSS, Framer Motion, Lucide
  API                Node.js, Express, TypeScript
  Database           MySQL 8 local / Supabase PostgreSQL production
  Authentication     Google OAuth 2.0
  Mail integration   Gmail REST API
  Tests              Vitest

### Repository layout

``` text
.
├── assets/                 # Original brand assets
├── client/                 # React web application
│   ├── public/
│   └── src/
│       ├── components/
│       ├── context/
│       ├── lib/
│       └── pages/
├── server/
│   ├── migrations/         # SQL schema migrations
│   ├── src/
│   │   ├── config/
│   │   ├── db/
│   │   ├── lib/
│   │   ├── middleware/
│   │   ├── routes/
│   │   └── services/
│   └── tests/
├── PLAN/                   # Product specification
├── docker-compose.yml
├── CHANGELOG.md
└── TODO.md
```

## Getting started

### Requirements

-   Node.js **20.11+**
-   npm **10+**
-   MySQL **8.0+** (Docker is recommended)
-   A Google Cloud project with an OAuth 2.0 **Web application** client

### 1. Install dependencies

Run from the repository root:

``` bash
npm install
```

### 2. Start MySQL

``` bash
docker compose up -d db
```

The included Docker Compose configuration uses:

  Setting    Value
  ---------- ---------------
  Database   `mmails`
  User       `mmails`
  Password   `mmails_pass`
  Port       `3307`

The database uses a persistent Docker volume. If you use an existing
MySQL instance instead, create the database and user yourself, then
update the `DB_*` variables.

### 3. Configure environment variables

The API reads `server/.env` as its canonical environment file. It falls
back to a repository-root `.env` only when `server/.env` is absent.
Process environment variables take precedence.

``` bash
cp .env.example server/.env
openssl rand -base64 32
```

Paste the generated value into `TOKEN_ENCRYPTION_KEY`. At minimum,
configure:

``` ini
NODE_ENV=development
PORT=4000

APP_ORIGIN=http://localhost:5173
API_PUBLIC_URL=http://localhost:4000

DB_HOST=127.0.0.1
DB_PORT=3307
DB_USER=mmails
DB_PASSWORD=mmails_pass
DB_NAME=mmails

GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=http://localhost:4000/api/auth/google/callback

TOKEN_ENCRYPTION_KEY=<generated-base64-key>
```

Keep `.env` files private. **Never commit OAuth credentials, database
passwords, or encryption keys.**

### 4. Configure Google OAuth

In [Google Cloud Console](https://console.cloud.google.com/):

1.  Select or create a Google Cloud project.
2.  Enable the **Gmail API**.
3.  Configure the OAuth consent screen.
4.  Create an OAuth client ID with application type **Web application**.
5.  Add the authorised JavaScript origin: `http://localhost:5173`.
6.  Add the authorised redirect URI:
    `http://localhost:4000/api/auth/google/callback`.
7.  Add your Google account as a test user while the app is in testing
    mode.
8.  Put the client ID and secret in `server/.env`, then restart the API.

Implemented scopes:

``` text
openid
email
profile
https://www.googleapis.com/auth/gmail.modify
https://www.googleapis.com/auth/gmail.send
```

`gmail.modify` and `gmail.send` are restricted Gmail scopes. A public
launch requires Google's applicable OAuth verification and security
assessment. Test-user access is suitable for development, subject to
Google's current project and consent-screen requirements.

**Important:** Enabling Google sign-in is not the same as enabling Gmail
API access. If Gmail requests return `403`, confirm that Gmail API is
enabled for the same Google Cloud project.

### 5. Run database migrations

``` bash
npm run migrate
```

Migrations are also applied automatically when the API starts. Running
this command explicitly is useful for an initial setup or CI check.

### 6. Start development

``` bash
npm run dev
```

The API health endpoint is:

``` text
http://localhost:4000/api/health
```

Open the web app, sign in with an authorised Google test account, grant
the requested permissions, and complete onboarding.

## Test on a phone over the same Wi-Fi

1.  Find your PC's current IPv4 address with `ipconfig`.
2.  Start Vite with a LAN host binding:

``` bash
npm run dev -- --host 0.0.0.0
```

3.  Make sure the API listens on `0.0.0.0` and the frontend uses the
    PC's LAN IP for API requests.
4.  Register the LAN origin and callback URI in Google Cloud OAuth
    settings.

For example, if your PC IP is `192.168.0.100`:

``` text
Web:      http://192.168.0.100:5173
API:      http://192.168.0.100:4000
Callback: http://192.168.0.100:4000/api/auth/google/callback
```

Allow inbound TCP ports `4000` and `5173` on Windows Defender Firewall
for **Private networks** only. Do not disable the firewall.

The project includes a Windows LAN launcher (`Start-MMails-LAN.bat`)
that can start local services and print available addresses. Use the
launcher included in your current project checkout.

## Production build

``` bash
npm run build
npm start
```

The API listens on port `4000` by default and serves `client/dist` when
the production client build is present.

For an HTTPS deployment, set `NODE_ENV=production` and
`SESSION_COOKIE_SECURE=true`; bind the API to `0.0.0.0`; configure the
production `APP_ORIGIN` and `API_PUBLIC_URL`; register the exact HTTPS
OAuth redirect URI in Google Cloud; and provide secrets through the
hosting provider's environment-variable settings.

## Production deployment (manual)

### Supabase PostgreSQL

Supabase is the production database target. Copy the exact **Session
Pooler** connection string from:

`Supabase Dashboard -> Project Settings -> Database -> Connection string -> Session pooler`

Set it as `DATABASE_URL` and set `DATABASE_SSL=true`. Do not invent or
paste a direct database hostname, port, or username; use the dashboard
value and copy the database password only into the hosting provider
environment settings.

The value is a complete PostgreSQL connection URI in the format
`postgresql://<session-pooler-username>:<encoded-password>@<session-pooler-host>:<session-pooler-port>/<database-name>`.
Copy the exact URI from Supabase, including its supplied host, port, and
username. Do not enter literal placeholders such as `POOLER_HOST`.
Production startup rejects incomplete or placeholder connection details,
and requires TLS (`DATABASE_SSL=true`).

Apply the PostgreSQL migrations while `DATABASE_URL` is set:

``` bash
npm run migrate -w @mmails/server
```

The migration runner uses a PostgreSQL advisory lock and records applied
filenames in `schema_migrations`. PostgreSQL migrations enable RLS on all
application tables and intentionally create no public Data API policies.
Supabase Data API exposure therefore does not grant public table access.

To copy an existing MySQL database into PostgreSQL without overwriting
PostgreSQL rows:

``` bash
npm run migrate:mysql-to-postgres -w @mmails/server
```

This script only reads the configured MySQL source and inserts missing
target rows with conflict-ignore behavior. It never truncates, drops, or
updates source or target data. Back up both databases before running it
and verify row counts before switching the application.

MySQL remains the default local database workflow. Setting
`DATABASE_URL` selects PostgreSQL mode; leaving it unset retains
`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME`.

### Render backend

Render configuration is prepared in `render.yaml`:

- Build: `npm install && npm run build`
- Start: `npm run start -w @mmails/server`
- Health check: `/api/health`
- Listen: Render supplies `PORT`; the server binds `0.0.0.0`

Enter these Render environment values from the dashboard:

| Variable | Source |
|---|---|
| `DATABASE_URL` | Supabase Session Pooler connection string |
| `DATABASE_SSL` | `true` |
| `DB_CONNECTION_LIMIT` | Optional; PostgreSQL pool size, defaults to `10` |
| `GOOGLE_CLIENT_ID` | Google OAuth web client |
| `GOOGLE_CLIENT_SECRET` | Google OAuth web client |
| `GOOGLE_REDIRECT_URI` | `https://mmails.vercel.app/api/auth/google/callback` |
| `TOKEN_ENCRYPTION_KEY` | Existing 32-byte base64 key; never rotate it automatically |
| `APP_ORIGIN` | `https://mmails.vercel.app` |
| `API_PUBLIC_URL` | `https://mmails.vercel.app/api` |
| `CORS_ALLOWED_ORIGINS` | `https://mmails.vercel.app` |
| `OAUTH_SUCCESS_REDIRECT` | `https://mmails.vercel.app` |
| `SESSION_COOKIE_SECURE` | `true` |
| `SESSION_TTL_DAYS` | `30` or your chosen explicit value |

Render provides the public backend hostname. Copy that hostname into
`vercel.json` only after choosing the exact Render service URL; the
repository intentionally contains a placeholder rather than a guessed
hostname.

### Vercel frontend

`vercel.json` sends `/api/:path*` to the Render backend before applying
the SPA fallback. Replace `RENDER_SERVICE_NAME.onrender.com` with the
actual Render HTTPS service host, then deploy the frontend manually.

Preserve these origins:

``` text
Frontend: https://mmails.vercel.app
Public API: https://mmails.vercel.app/api
OAuth login start: https://mmails.vercel.app/api/auth/google/start
OAuth callback: https://mmails.vercel.app/api/auth/google/callback
```

The callback is not `/start`. Google OAuth must register the callback
URL, while the browser-facing login URL remains `/start`.

### Google OAuth

In Google Cloud Console, register:

- Authorized JavaScript origin: `https://mmails.vercel.app`
- Authorized redirect URI: `https://mmails.vercel.app/api/auth/google/callback`

Keep the Google OAuth client secret in Render only. The frontend must
not receive database or encryption credentials.

### Environment templates

- `.env.development.example`: MySQL localhost development.
- `.env.production.example`: Supabase/Render/Vercel placeholders.
- `.env.example`: mixed local template with PostgreSQL values left blank.

The production startup check requires a complete PostgreSQL `DATABASE_URL`,
`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, and
`TOKEN_ENCRYPTION_KEY`. `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, and
`DB_NAME` are for the local MySQL workflow; do not use them to configure the
Render PostgreSQL connection.

### Troubleshooting

- `missing DATABASE_URL`: set the exact Supabase Session Pooler URL on
  Render.
- `getaddrinfo ENOTFOUND POOLER_HOST`: `DATABASE_URL` still contains a
  placeholder hostname. Copy the full connection URI from the Supabase
  Session Pooler dashboard; do not guess the host.
- `SSL/TLS database error`: verify `DATABASE_SSL=true` and use the
  Session Pooler URL, not a guessed direct-host URL.
- OAuth `redirect_uri_mismatch`: confirm Google contains the exact
  `/api/auth/google/callback` production URL.
- Session or handoff cookie missing: verify HTTPS, `Secure=true`,
  Vercel proxying, and `APP_ORIGIN=https://mmails.vercel.app`.
- CORS/403 origin rejection: ensure no unapproved public origin is
  present in `CORS_ALLOWED_ORIGINS`.
- Poller inactive: another healthy instance holds the PostgreSQL
  advisory lock; the lock is process-safe across restarts and instances.
- Health check degraded: inspect database connectivity and
  `DATABASE_URL`; do not expose database password values in logs.

### Production launch checklist

- [ ] Supabase Session Pooler URL copied from the dashboard
- [ ] PostgreSQL migrations applied and RLS inspected
- [ ] Existing MySQL migration completed and row counts verified
- [ ] Gmail refresh/access tokens remain decryptable with the existing key
- [ ] Render service uses the free or chosen plan, dynamic `PORT`, and health path
- [ ] Vercel `/api/*` destination points to the actual Render HTTPS hostname
- [ ] Google JavaScript origin and callback URI registered exactly
- [ ] Secure, HttpOnly, SameSite session cookies verified
- [ ] `/api/health` returns `database: "ok"` before launch
- [ ] Live Gmail and Google OAuth paths tested with a real test account

## Available scripts

  Command               Description
  --------------------- ----------------------------------------
  `npm run dev`         Run API and Vite development servers
  `npm run build`       Type-check and build server and client
  `npm run typecheck`   TypeScript checks for both workspaces
  `npm test`            Run the Vitest test suite
  `npm run migrate`     Apply SQL migrations
  `npm run migrate:mysql-to-postgres -w @mmails/server` Copy existing MySQL rows into PostgreSQL
  `npm start`           Start the compiled API

## API overview

All API routes are under `/api`.

  ---------------------------------------------------------------------
  Area                               Main endpoints
  ---------------------------------- ----------------------------------
  Authentication                     `/auth/google/start`,
                                     `/auth/google/callback`,
                                     `/auth/status`, `/auth/logout`,
                                     `/auth/disconnect`

  Account                            `/me`, `/auth/delete-account`

  Messages                           `/messages`, `/messages/counts`,
                                     `/messages/:threadId`

  Organisation                       `/categories/move`,
                                     `/categories/undo`,
                                     `/categories/why/:threadId`,
                                     `/rules`

  Sync                               `/sync/status`, `/sync`,
                                     `/sync/older`

  OTP                                `/otp/recent`, `/otp/dismiss`

  Compose                            `/drafts`, `/send`

  Feeds                              `/updates`, `/saved`

  Search                             `/search`

  Settings                           `/settings`

  Health                             `/health`
  ---------------------------------------------------------------------

Authenticated routes require the session cookie. State-changing routes
also validate the request origin. API errors use a consistent response
shape:

``` json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable message",
    "details": {},
    "retryable": false
  }
}
```

## Security and privacy

-   OAuth access and refresh tokens are encrypted at rest using
    AES-256-GCM.
-   The browser receives an opaque, `httpOnly`, `SameSite=Lax` session
    cookie; the database stores only its hash.
-   OAuth uses single-use state validation and PKCE S256.
-   Refresh tokens are never sent to the frontend.
-   State-changing requests validate their origin.
-   Request bodies and query parameters are validated; SQL queries are
    parameterised.
-   Email HTML is sanitised and sandboxed. Remote images are blocked by
    default.
-   Attachment names and sizes are validated.
-   Logs redact codes and credential-like values; request logging avoids
    email bodies.
-   Disconnecting revokes the Google grant and removes stored mail
    metadata.

### What Mmails stores

Mmails stores account information, minimal message metadata, settings,
rules, corrections, encrypted OAuth tokens, session hashes, and
send-idempotency records.

Mmails does **not** store full email bodies, attachment contents, or
verification-code values in its database.

## Verification

Verification recorded on **12 December 2026**, against a real MySQL 8.4
instance:

  ---------------------------------------------------------------------
  Check                              Result
  ---------------------------------- ----------------------------------
  TypeScript checks                  Passed

  Production build                   Passed

  Vitest suite                       **32/32 passed**

  SQL migrations                     Applied; 14 application tables
                                     plus migration tracking table
                                     verified

  Authenticated API smoke suite      **31/31 passed**

  Security negative checks           Cross-origin write rejected;
                                     invalid recipients and executable
                                     attachments rejected

  Log inspection                     No test OTP, bearer token, JWT, or
                                     email-body text found

  Localhost and simulated LAN        Passed
  session checks                     
  ---------------------------------------------------------------------

### Not yet verified end-to-end

The following require the owner to complete Google consent and test with
a real Gmail account:

-   Live Gmail message fetch and History API sync.
-   Live email sending and timeout recovery.
-   Gmail attachment upload.
-   Full real-account OAuth consent flow.

These paths are implemented, but they are **not represented as
live-tested** by the verification results above.

## Current scope and limitations

-   MVP supports one Gmail account per Mmails user.
-   Public release requires Google's applicable verification for
    restricted Gmail scopes.
-   Drafts autosave to Gmail; there is no separate drafts browser in the
    current UI.
-   OTP detection is heuristic. Low-confidence matches do not trigger
    popups.
-   Live updates use polling rather than push notifications.
-   Native Android/Capacitor support and Firebase Cloud Messaging push
    notifications are future work, not part of this build.

## Roadmap

-   [ ] Complete real-account Gmail OAuth and end-to-end testing.
-   [ ] Validate production deployment and managed database operations.
-   [ ] Finish native Android packaging: Rust backend source and Kotlin shell
    exist under `android/` but are not compiled, and Gmail calls plus native
    Google sign-in are still outstanding (see
    `docs/engineering/IMPLEMENTATION_REPORT.md`).
-   [ ] Add push notifications with Firebase Cloud Messaging.
-   [ ] Evaluate multi-account support.
-   [ ] Prepare Google OAuth verification for public availability.

------------------------------------------------------------------------

**Mmails** is a product of **[Eagox
Studio](https://eagoxstudio.vercel.app/)**.

Created by **Md. Al Shahriar Sowan**.

*Your emails. One place. Less hassle.*
