# Mmails

**Modern mail for Gen Z.** Mmails is a Gmail-connected, conversation-first email client that organises mail into calm threads, sorts it automatically, keeps verification codes one tap away, and lets you read, search, compose and send without leaving the app.

- **Publisher:** Eagox Studio
- **Creator:** Md Al Shahriar Sowan
- **Stack:** React + TypeScript + Vite + Tailwind CSS + Framer Motion + Lucide · Node.js + Express + TypeScript · MySQL 8 · Google OAuth 2.0 + Gmail REST API

> **Status — functional MVP.** All application code, the schema, migrations, unit tests and a 31-check authenticated API smoke suite are complete and verified against MySQL 8.4. A real Gmail account sign-in, live sync and live send require the owner to complete Google consent in a browser; those live calls are **not** claimed as tested. See [Verification](#verification-performed).

---

## Features

- **Gmail OAuth 2.0** with state + PKCE, encrypted token storage, opaque server sessions and one-click disconnect that revokes the Google grant.
- **Real Gmail sync** — latest 30 days on first run, paginated initial sync, History API incremental sync, on-demand older pages, duplicate-safe upserts and controlled full resync when a history cursor expires.
- **Conversation system** keyed by Gmail `threadId`; messages are never merged just because a sender matches.
- **Automatic categories** — Inbox, Auth, Channels, GitHub, Others — plus a separate **Updates** feed. Classification priority: confirmed Auth/OTP → manual correction → ordered user rules → defaults (GitHub → Social/Updates → Channels → Inbox → Others).
- **Rules and corrections** — create/order/disable rules, test them against recent mail, move a message/thread/sender/domain, see **why** a conversation is where it is, undo the last change. Moving likely security mail out of Auth requires an explicit acknowledgement.
- **OTP detection** — conservative, confidence-based, extracted in memory only. Recent high-confidence codes (default 5 minutes) appear in a copyable dialog on app open and while the app is running. Codes are never stored, logged, pushed or sent to analytics. Uncertain codes stay in Auth without a popup.
- **Safe reader** — sanitized HTML in a sandboxed iframe, remote images blocked by default (with opt-in), scripts/forms/frames stripped, attachments proxied with safe filenames, reply / reply-all / forward, archive, trash, star, read state.
- **Compose** — To/Cc/Bcc, subjects, plain-text-to-HTML body, attachments, Gmail draft autosave, and **Undo Send** (6 second client-side hold). Sends are idempotent and an ambiguous timeout is resolved by checking the Gmail Sent folder for the generated Message-ID before any retry.
- **Search** through Gmail (`q`, sender, subject, date range, unread, attachment, category) with loading, empty and error states.
- **Profile and Settings** — theme (light/dark/system), accent, text size, density, page size, category visibility/order, OTP popup preferences, notifications, remote-image policy, sync status/manual sync, privacy controls, disconnect and account deletion. Every visible control works or is explicitly marked unavailable.
- **Responsive** — desktop sidebar + list + reading pane, tablet single pane, mobile bottom navigation (Home, Compose, Updates, Profile) with a horizontally scrollable category rail and 44 px touch targets. Reduced-motion support throughout.

---

## Repository layout

```
.
├── assets/                    # Supplied brand assets (source)
├── client/                    # React SPA
│   ├── public/                # icon.png, icon.ico, favicon.ico, manifest
│   └── src/
│       ├── components/        # Shell, reader, dialogs, primitives
│       ├── context/           # Auth, mail data, toasts
│       ├── lib/               # API client + helpers
│       └── pages/             # Login, Onboarding, Home, Compose, Updates, …
├── server/
│   ├── migrations/            # 001_init.sql (14 tables + schema_migrations)
│   ├── src/
│   │   ├── config/            # Env loading + validation
│   │   ├── db/                # Pool, migrations runner
│   │   ├── lib/               # Crypto, errors, logger, sanitizer
│   │   ├── middleware/        # Auth, origin check, rate limits, errors
│   │   ├── routes/            # auth, me, messages, categories, rules, sync,
│   │   │                      # otp, search, updates/saved, settings, compose
│   │   └── services/          # Gmail client, sync, classify, OTP, send, tokens…
│   └── tests/                 # Vitest: OTP, classification, security
├── PLAN/                      # Product specification (source of truth)
├── docker-compose.yml         # Local MySQL 8.4
├── CHANGELOG.md
└── TODO.md
```

---

## Getting started

### Prerequisites

- Node.js **20.11+** and npm 10+
- MySQL **8.0+** (Docker is the easiest path)
- A Google Cloud project with an OAuth 2.0 **Web application** client

### 1. Install dependencies

```bash
npm install
```

### 2. Start a database

With Docker:

```bash
docker compose up -d db
```

This creates database `mmails`, user `mmails` / password `mmails_pass` on port **`3307`**, with a persistent volume. The default `server/.env` and `DB_PORT` use 3307 so the app never collides with a local MySQL on 3306. If you use an existing MySQL server, create the database and user yourself and update `DB_*` in the environment file.

### 3. Configure the server

```bash
cp .env.example server/.env
openssl rand -base64 32     # paste into TOKEN_ENCRYPTION_KEY
```

Environment loading rules:

- The API reads **`server/.env`** (canonical), falling back to a repository-root `.env` only when `server/.env` is absent.
- Variables already present in the process environment always win, so deployment secrets can be injected without a file.
- `.env` files are git-ignored. Never commit them.

Fill in at minimum:

```ini
DB_PORT=3307
DB_USER=mmails
DB_PASSWORD=mmails_pass
DB_NAME=mmails
TOKEN_ENCRYPTION_KEY=<32 random bytes, base64>
```

### 4. Create the Google OAuth client

In [Google Cloud Console](https://console.cloud.google.com/) → APIs & Services:

1. Enable the **Gmail API**.
2. Configure the OAuth consent screen (External is fine for testing).
3. Create credentials → **OAuth client ID** → **Web application**.
4. Authorised JavaScript origin: `http://localhost:5173` (add your LAN origin too, e.g. `http://192.168.0.100:5173`)
5. Authorised redirect URIs (add both):
   - `http://localhost:4000/api/auth/google/callback`
   - `http://192.168.0.100:4000/api/auth/google/callback` — the launcher prints the exact LAN URI for your current IP
6. Add your own Google account under **Test users** while the app is unverified.

Mmails derives the OAuth callback from the browser's host (localhost or LAN IP) and stores that origin with the single-use state. Both callback URIs must be registered in Google Cloud; the app never redirects a LAN login to localhost.

Paste the client ID and secret into `server/.env`, then restart the API.

Requested scopes (minimum for the implemented features):

```
openid
email
profile
https://www.googleapis.com/auth/gmail.modify
https://www.googleapis.com/auth/gmail.send
```

`gmail.modify` and `gmail.send` are Google **restricted scopes**. Test users work without review, but a public launch requires Google OAuth verification and a **CASA security assessment**. Mmails does not request full mailbox deletion scope and never requests your Google password.

> **Enable the Gmail API itself.** Sign-in can succeed while Gmail calls fail with `403` if the API is disabled. Open Google Cloud Console → APIs & Services → Library → **Gmail API** → Enable (direct link: `https://console.developers.google.com/apis/api/gmail.googleapis.com/overview?project=YOUR_PROJECT_ID`), wait a minute, then use **Sync now**. Mmails shows “The Gmail API is disabled for this Google Cloud project” for this case.

### 5. Run migrations

```bash
npm run migrate
```

Migrations are also applied automatically at API startup, so this is mainly for CI or a first explicit check.

### 6. Develop

```bash
npm run dev
```

- Web: <http://localhost:5173> (Vite proxies `/api` to the API)
- API: <http://localhost:4000> (`GET /api/health`)

Sign in with the Google test user, approve the scopes, and the onboarding screen will trigger the first 30-day sync.

### 7. One-click LAN start (Windows)

Double-click **`Start-MMails-LAN.bat`** in the project root. It can be launched from any directory:

- resolves the project root from the BAT file itself
- checks Node.js, npm and workspace dependencies
- verifies MySQL on the port in `server/.env` (3307), starting the existing `mmails-mysql` container or `docker compose up -d db` when needed
- starts the API and Vite on `0.0.0.0`, preserving the browser's host for OAuth
- detects the active LAN IPv4 (for example `192.168.0.103`), prints LOCAL / LAN / BACKEND URLs and opens the app
- skips services that are already listening, so re-running it does not create duplicates
- never prints `.env` values

For a LAN phone login, register `http://<detected-LAN-IP>:4000/api/auth/google/callback` in Google Cloud. If another device cannot connect, allow Node.js on **Private networks** for inbound TCP **4000** and **5173** in Windows Defender Firewall; do not disable the firewall.

Run `Start-MMails-LAN.bat --check` to validate the environment without starting any service.

### 8. Production build

```bash
npm run build     # server tsc + client tsc/vite
npm start         # API on :4000, also serves client/dist
```

Open <http://localhost:4000>. For HTTPS deployment set `SESSION_COOKIE_SECURE=true`, bind `HOST=0.0.0.0`, and update `APP_ORIGIN`, `API_PUBLIC_URL` and the registered Google redirect URIs to the public origin.

---

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | API (tsx watch) + Vite dev server together |
| `npm run build` | Type-check and build server and client |
| `npm run typecheck` | TypeScript checks for both workspaces |
| `npm test` | Vitest suite (OTP, classification, security) |
| `npm run migrate` | Apply SQL migrations |
| `npm start` | Run the compiled API (serves `client/dist` when present) |

## Configuration reference

| Variable | Default | Notes |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` enforces secure cookies/keys |
| `HOST` | `0.0.0.0` | API bind address (LAN reachable) |
| `PORT` | `4000` | API port |
| `APP_ORIGIN` | `http://localhost:5173` | Fallback web origin; OAuth uses the browser host |
| `API_PUBLIC_URL` | `http://localhost:4000` | API base URL; its port builds the OAuth callback |
| `ALLOWED_ORIGINS` | empty | Comma-separated extra browser origins allowed to call the API |
| `DB_HOST` / `DB_PORT` | `127.0.0.1` / `3307` | MySQL |
| `DB_USER` / `DB_PASSWORD` / `DB_NAME` | `mmails` / — / `mmails` | MySQL credentials |
| `DB_CONNECTION_LIMIT` | `10` | Pool size |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | — | Required to connect Gmail |
| `GOOGLE_REDIRECT_URI` | `http://localhost:4000/api/auth/google/callback` | Fallback only; the per-request host-derived callback must be registered in Google Console |
| `TOKEN_ENCRYPTION_KEY` | — | Base64 32 bytes; **required in production** |
| `SESSION_COOKIE_NAME` | `mmails_session` | httpOnly session cookie |
| `SESSION_TTL_DAYS` | `30` | Session lifetime |
| `SESSION_COOKIE_SECURE` | `false` | Set `true` behind HTTPS |
| `GMAIL_POLL_INTERVAL_MS` | `30000` | Incremental sync cadence |
| `GMAIL_POLL_ENABLED` | `true` | Disable background polling locally if desired |
| `OTP_RECENT_WINDOW_MINUTES` | `5` | Popup window for recent codes |
| `MAX_ATTACHMENT_BYTES` | `10485760` | Per-file and total attachment cap |
| `JSON_BODY_LIMIT` | `40mb` | Base64 attachment request cap |

---

## How it works

**Authentication and tokens.** The server starts Google's authorization-code flow with a single-use `state` bound to an httpOnly cookie and PKCE S256, exchanges the code server-side, and stores refresh/access tokens AES-256-GCM encrypted (`v1:iv:tag:ciphertext`). The callback is derived from the host the browser actually used (localhost or LAN), and that origin is stored with the state so the post-login redirect returns to the same site. The browser only receives an opaque random session token in an httpOnly, SameSite=Lax cookie; only its SHA-256 hash is stored. Refresh tokens never reach the frontend.

**Sync.** `POST /api/sync` or the scheduler asks Gmail for messages newer than 30 days, 100 per page and up to 5 pages per run. Threads and messages are upserted by Gmail IDs, so replays are harmless. The `historyId` cursor is persisted only after every page of a run is processed. A 404 from `users.history.list` triggers one controlled full resync. Gmail 429/5xx errors are retried with exponential backoff; quota errors are surfaced as actionable messages. Older mail is loaded on demand with a persisted page token.

**Classification.** Messages are classified deterministically and the reason/source is stored (`auth_detection`, `manual`, `rule`, `default`). Auth detection wins over everything. Manual corrections are per-message overrides and can be undone. User rules run in order, then defaults. Gmail's `CATEGORY_SOCIAL`, `CATEGORY_PROMOTIONS` and `List-Unsubscribe` signals feed the Updates flag while the primary category stays one of the five Home categories. Moving a thread out of Auth without `acknowledgeSecurity` returns `409` with `details.securityWarning`.

**OTP.** Candidate codes are extracted from subject/snippet in memory with issuer and context scoring. Only high-confidence codes inside the recent window produce a dialog; copies are one tap, notifications are deduplicated by message ID, and dismissals are stored without the code. The database has no column for a code value.

**Sending.** The client holds mail for 6 seconds so Undo Send can cancel it. The server builds RFC 5322 MIME (encoded subjects, CRLF-safe headers, sanitized attachment names) and records an idempotency attempt. If a send times out, it searches Gmail Sent for the generated `Message-ID`; a retry happens only when the message is definitively absent.

**Email safety.** Full bodies are fetched on demand and sanitized with `sanitize-html` (no scripts, forms, iframes, objects, event handlers or `javascript:` URLs), wrapped in a restrictive CSP document and rendered in a sandboxed iframe. Remote images are blocked unless the user allows them; link URLs are hardened. Bodies and attachments are not stored in MySQL.

## API overview

All routes are under `/api`. Authenticated routes require the session cookie; write routes also verify `Origin`.

| Area | Routes |
| --- | --- |
| Auth | `GET /auth/google/start`, `GET /auth/google/callback`, `GET /auth/status`, `POST /auth/logout`, `POST /auth/reconnect`, `POST /auth/disconnect`, `POST /auth/delete-account` |
| Session | `GET /me` |
| Mail | `GET /messages`, `GET /messages/counts`, `GET /messages/:threadId`, `POST /messages/:threadId/{read,archive,star,trash,untrash}`, `GET /messages/:threadId/attachments/:messageId/:attachmentId` |
| Organisation | `POST /categories/move`, `POST /categories/undo`, `GET /categories/why/:threadId`, `GET|POST /rules`, `PATCH|DELETE /rules/:id`, `POST /rules/reorder`, `POST /rules/test`, `POST /rules/:id/apply` |
| Sync | `GET /sync/status`, `POST /sync`, `POST /sync/older` |
| OTP | `GET /otp/recent`, `POST /otp/dismiss` |
| Compose | `POST /drafts`, `DELETE /drafts/:draftId`, `POST /send` |
| Feeds | `GET /updates`, `GET /saved`, `POST /saved/:threadId/toggle` |
| Search | `GET /search` |
| Settings | `GET /settings`, `PATCH /settings`, `POST /settings/reset` |
| Health | `GET /health` |

Errors share one shape: `{ "error": { "code", "message", "details", "retryable" } }`.

## Security model

- Encrypted OAuth tokens at rest; no token material in API responses or logs.
- httpOnly SameSite=Lax sessions, hashed in the database, with server-side revocation.
- Single-use OAuth state + PKCE; OAuth errors are redirected, never dumped.
- Origin verification for state-changing requests and per-account rate limits on sensitive routes.
- Zod validation on every body/query; parameterised SQL only.
- Sanitized mail HTML, sandboxed rendering, CSP, blocked remote images, `nosniff` attachment downloads, type/size validation and safe filenames.
- Log redaction for codes, bearer tokens and JWTs; request logging records paths, not bodies.
- Disconnect revokes the Google grant and deletes stored mail metadata. Account deletion cascades.

## Verification performed

On 2026-12-12, against a real MySQL 8.4 instance:

- `npm run typecheck` — server and client pass.
- `npm run build` — server compiles; client production build succeeds.
- `npm test` — **32/32** Vitest tests pass: OTP detection edge cases (7), classification priority/defaults (12), MIME builder, sanitizer/CSP, token encryption/tampering, session hashing and log redaction (13).
- `npm run migrate` — migration applied; 14 application tables plus `schema_migrations` verified.
- Authenticated HTTP smoke suite — **31/31 checks passed**: public health, anonymous rejection, session bootstrap, category listing/counts, OTP surfacing and dismissal suppression, security warning → acknowledged move → why-here → undo, reader with safe credential error, Updates, saved threads, settings patch/reset, rules CRUD/testing, search validation and `needs_reauth`, safe sync failure.
- Log inspection after those requests: zero occurrences of the test code, bearer tokens, JWTs or email body text.
- Additional negative checks: empty recipients and executable attachments rejected; cross-origin write rejected with `403`.
- OAuth start returns **302 to Google** without a session (direct API, localhost proxy and simulated LAN host), with a state cookie and PKCE S256.
- Callback with a fabricated code redirects to `login?error=oauth_failed`; reusing the single-use state redirects to `state_expired`.
- Session persistence through the Vite proxy returned 200 for `/api/me` on localhost and the LAN IP; disconnect returned 200, invalidated the session and deleted mail metadata; account deletion required `DELETE` and cascaded.
- UI screenshots at 1440x900 and a true 390x844 mobile viewport showed no horizontal overflow on the cleaned login and Home screens.

**Not verified in this environment:** completing Google consent for a real account, live Gmail fetch/history sync, live send/undo-timeout recovery, and attachment upload to Gmail. The OAuth client is configured through environment variables, but no real account consented here. These paths are implemented and unit-tested where possible; they must be exercised by the owner with a test Google account. LAN Google sign-in additionally requires the LAN callback URI to be registered in Google Cloud.

## Known limitations

- Google verification and CASA are external prerequisites for public launch with restricted Gmail scopes.
- One Gmail account per Mmails user (MVP scope).
- Drafts autosave to Gmail and are discarded after sending; there is no separate drafts browser in the UI.
- Android/Capacitor + FCM push is a documented future step, not part of this build.
- OTP detection is heuristic by design: uncertain codes remain readable in Auth but do not trigger popups.
- The web app is a single-page client; live updates use polling (30 s sync + OTP polling), not push.

## Data and privacy

Mmails stores account metadata, minimal message metadata (sender, recipients, subject, snippet, date, labels, category, attachment names), settings, rules, corrections, encrypted OAuth tokens, sessions and send idempotency records. It does **not** store full bodies, attachment contents or verification codes. Disconnecting deletes stored mail metadata and revokes the Google grant.

## Credits

Mmails is a product of **Eagox Studio**, created by **Md Al Shahriar Sowan**. Brand assets are the supplied originals in `assets/`.
#   M m a i l s  
 