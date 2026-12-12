# Changelog

All notable changes to Mmails are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses semantic versioning.

## [1.1.0] — 2026-12-12

Stabilization, LAN support and UI cleanup.

### Fixed

- Google OAuth start was served by a stale build and returned `401` to anonymous requests. The API now starts cleanly on port 4000 and the start route is verified public (302 to Google, no session).
- OAuth callbacks were pinned to one configured origin. The callback is now derived from the browser's actual host (localhost or LAN IP) and stored with the single-use state, so both work without redirecting a LAN login to localhost.
- Sync did not apply saved category overrides to newly fetched mail because override maps were keyed by local thread UUIDs while Gmail metadata uses `gmailThreadId`. The lookup now joins threads and uses the Gmail thread ID.
- Disconnect is no longer blocked by `requireAccount`, so a revoked or expired grant can always be removed.

### Added

- `HOST` (default `0.0.0.0`), `ALLOWED_ORIGINS`, LAN-aware CORS/Origin checks, and host-preserving Vite proxying.
- `Start-MMails-LAN.bat`: one-click MySQL/API/frontend startup, LAN IPv4 detection, duplicate-port protection, dependency and env checks, health wait, browser launch, and firewall/Google redirect guidance. `--check` validates without starting services.
- Docker Compose MySQL now maps port **3307** to match the server defaults.
- OAuth callback URIs can be added for localhost and LAN; the launcher prints the exact LAN URI to register.

### Changed

- Login is a focused, minimal screen: branding, one Google button and privacy details. The marketing preview section was removed.
- Home no longer shows redundant conversation counts, a duplicate sync banner, or an "end of list" label. The desktop category rail is hidden because the sidebar already owns category navigation; capsules remain on mobile/tablet.
- Removed decorative inactive category-pill animation and tightened unread-badge markup.

### Verified

- OAuth start is public and redirects to Google for direct, localhost-proxy and simulated LAN requests; state reuse is rejected.
- Session bootstrap through the Vite proxy works on localhost and LAN; cross-origin writes return 403; disconnect and account deletion work and clean up data.
- Login and Home render without horizontal overflow at 1440x900 and 390x844.
- Anonymous protected endpoints still return `401`.

## [1.0.0] — 2026-12-12

First functional MVP of Mmails, built from the `PLAN/` specification.

### Added

- npm-workspaces monorepo: Express/TypeScript API (`server/`) and React/Vite/Tailwind client (`client/`).
- MySQL schema with migrations, unique constraints and indexes for users, sessions, accounts, encrypted OAuth credentials, OAuth state, threads, messages, rules, overrides, settings, sync state, saved items, OTP dismissals and send attempts.
- Google OAuth 2.0 authorization-code flow with PKCE S256, single-use state bound to a cookie, encrypted token storage (AES-256-GCM) and revoke-on-disconnect.
- Opaque server sessions in httpOnly SameSite=Lax cookies, stored as SHA-256 hashes.
- Gmail REST client (fetch): profile, message/thread listing, batch metadata, full bodies, history, labels, drafts, send, attachments.
- Initial 30-day paginated sync, bounded per-run pages, on-demand older mail, History-API incremental sync every 30 s, controlled resync on expired cursors, retry/backoff and duplicate-safe upserts.
- Conversation-first UI using Gmail `threadId`; unread/read, archive, trash, star, attachments and conversation history.
- Category engine (Inbox, Auth, Channels, GitHub, Others) with Auth-first priority, manual corrections, ordered rules, recorded reasons and a separate Updates feed.
- Category capsules with unread counts, move dialog with Auth security warning, why-here explanation and undo.
- OTP detector with confidence/context/issuer scoring, in-memory-only codes, recent-code dialog, one-tap copy, dedupe and dismissal suppression.
- Safe HTML reader: sanitization, restrictive CSP, sandboxed iframe, remote images blocked by default with opt-in, hardened links.
- Compose with To/Cc/Bcc, attachments, Gmail draft autosave and discard, reply/reply-all/forward quoting.
- Undo Send with a 6-second client hold and idempotent sends; ambiguous timeouts verify Gmail Sent before retrying.
- Gmail-connected search with sender, subject, text, date, unread, attachment and category filters.
- Profile and working settings: theme (light/dark/system), accent, text size, density, page size, category visibility/order, OTP popup preferences, notifications, privacy, remote images, sync and account controls.
- Responsive desktop three-pane, tablet single-pane and mobile layouts with fixed bottom navigation, scrollable capsules, reduced-motion support and accessible targets.
- Supplied brand assets used for app icon, favicon and manifest; login/onboarding/empty/error/loading states.
- Docker Compose MySQL service, environment template, README and implementation checklist.

### Security

- Zod validation on all inputs, parameterised SQL, Origin checks on writes, per-account rate limits, secure cookie options.
- Attachment type/size validation, safe filenames and `nosniff` downloads.
- Log redaction for codes, bearer tokens and JWTs; no OTP values, email bodies or tokens persisted or logged.

### Verified

- 32/32 unit tests pass (OTP, classification, MIME, sanitization, crypto, log redaction).
- Server and client typechecks and production builds pass.
- Migration applied to MySQL 8.4; 31/31 authenticated API smoke checks passed, including OTP suppression, Auth-move warning, undo, rules, settings, updates, saved and search/sync failure handling.
- API logs contain no test OTP code, token material or email body text.

### Not verified

- Live Gmail consent, fetch/history sync, send and draft operations against a real mailbox, because no Google account completed consent in the build environment. Follow the README to test with a Google test user.

### Known requirements

- Public deployment requires Google OAuth verification and a CASA security assessment for the restricted `gmail.modify` and `gmail.send` scopes.
