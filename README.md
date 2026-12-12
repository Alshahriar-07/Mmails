::: {align="center"}
# Mmails

### Your emails. One place. Less hassle.

A conversation-first Gmail client designed to make email feel calmer,
faster, and easier to manage.

**Web · Gmail · Smart organisation · OTP access**

**Built by [Eagox Studio](https://eagoxstudio.vercel.app/)**
:::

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
> implemented and verified against MySQL 8.4. Live Gmail account consent
> and end-to-end Gmail operations still need to be tested by the project
> owner with a real Google test account.

## ✨ Features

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

## 🧱 Architecture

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
                         │      MySQL 8       │
                         │  Metadata + state  │
                         └────────────────────┘
```

  Layer              Technology
  ------------------ -------------------------------------
  Web client         React, TypeScript, Vite
  UI                 Tailwind CSS, Framer Motion, Lucide
  API                Node.js, Express, TypeScript
  Database           MySQL 8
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

## 🚀 Getting started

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

## 📱 Test on a phone over the same Wi-Fi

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

## 📦 Production build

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
hosting provider's environment-variable settings. Use a managed
MySQL-compatible database with backups and TLS.

## ⚙️ Available scripts

  Command               Description
  --------------------- ----------------------------------------
  `npm run dev`         Run API and Vite development servers
  `npm run build`       Type-check and build server and client
  `npm run typecheck`   TypeScript checks for both workspaces
  `npm test`            Run the Vitest test suite
  `npm run migrate`     Apply SQL migrations
  `npm start`           Start the compiled API

## 🔌 API overview

All API routes are under `/api`.

  -----------------------------------------------------------------------
  Area                                Main endpoints
  ----------------------------------- -----------------------------------
  Authentication                      `/auth/google/start`,
                                      `/auth/google/callback`,
                                      `/auth/status`, `/auth/logout`,
                                      `/auth/disconnect`

  Account                             `/me`, `/auth/delete-account`

  Messages                            `/messages`, `/messages/counts`,
                                      `/messages/:threadId`

  Organisation                        `/categories/move`,
                                      `/categories/undo`,
                                      `/categories/why/:threadId`,
                                      `/rules`

  Sync                                `/sync/status`, `/sync`,
                                      `/sync/older`

  OTP                                 `/otp/recent`, `/otp/dismiss`

  Compose                             `/drafts`, `/send`

  Feeds                               `/updates`, `/saved`

  Search                              `/search`

  Settings                            `/settings`

  Health                              `/health`
  -----------------------------------------------------------------------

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

## 🔐 Security and privacy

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

## ✅ Verification

Verification recorded on **12 December 2026**, against a real MySQL 8.4
instance:

  -----------------------------------------------------------------------
  Check                               Result
  ----------------------------------- -----------------------------------
  TypeScript checks                   Passed

  Production build                    Passed

  Vitest suite                        **32/32 passed**

  SQL migrations                      Applied; 14 application tables plus
                                      migration tracking table verified

  Authenticated API smoke suite       **31/31 passed**

  Security negative checks            Cross-origin write rejected;
                                      invalid recipients and executable
                                      attachments rejected

  Log inspection                      No test OTP, bearer token, JWT, or
                                      email-body text found

  Localhost and simulated LAN session Passed
  checks                              
  -----------------------------------------------------------------------

### Not yet verified end-to-end

The following require the owner to complete Google consent and test with
a real Gmail account:

-   Live Gmail message fetch and History API sync.
-   Live email sending and timeout recovery.
-   Gmail attachment upload.
-   Full real-account OAuth consent flow.

These paths are implemented, but they are **not represented as
live-tested** by the verification results above.

## ⚠️ Current scope and limitations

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

## 🗺️ Roadmap

-   [ ] Complete real-account Gmail OAuth and end-to-end testing.
-   [ ] Validate production deployment and managed database operations.
-   [ ] Add native Android packaging.
-   [ ] Add push notifications with Firebase Cloud Messaging.
-   [ ] Evaluate multi-account support.
-   [ ] Prepare Google OAuth verification for public availability.

------------------------------------------------------------------------

::: {align="center"}
**Mmails** is a product of **[Eagox
Studio](https://eagoxstudio.vercel.app/)**.

Created by **Md. Al Shahriar Sowan**.

*Your emails. One place. Less hassle.*
:::
#   M m a i l s  
 