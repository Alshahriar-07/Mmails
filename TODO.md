# Mmails — Implementation Checklist

Derived from `PLAN/plan.md`, `PLAN/features.md`, `PLAN/design-system.md`,
`PLAN/technical-architecture.md` and `PLAN/pages/*.md`.

Legend: `[x]` implemented in this repository · `[ ]` not implemented / blocked.

## Phase 1 — Foundation
- [x] Monorepo (npm workspaces): `server/` (Express + TS), `client/` (React + Vite + TS).
- [x] Environment configuration with validation (`.env.example`, `src/config/env.ts`).
- [x] MySQL pool, SQL migrations and migration runner (`server/migrations`, `src/db/migrate.ts`).
- [x] Schema: users, sessions, mail_accounts, oauth_credentials, oauth_states, mail_threads,
      mail_messages, category_rules, message_category_overrides, user_settings, sync_states,
      saved_items, otp_dismissals, send_attempts — unique constraints + indexes.
- [x] Design tokens (light/dark, accent, text size, density) as CSS variables.
- [x] Shared UI components (buttons, capsule rail, conversation row, dialog, toasts, skeletons, empty/error states).
- [x] Branding uses supplied assets (`assets/icon.png`, `assets/icon.ico`, `assets/favicon.ico`).

## Phase 2 — Authentication
- [x] Google OAuth 2.0 server-side authorization-code flow with `state` + PKCE.
- [x] Encrypted refresh/access tokens at rest (AES-256-GCM), never sent to the browser.
- [x] Opaque server sessions in httpOnly, SameSite=Lax cookies; token hashed in DB.
- [x] Connect / reconnect / disconnect (revokes Google grant) controls.
- [x] OAuth error handling: cancel, denied, expired state, network failure, missing config.
- [ ] Public-launch Google verification + CASA security assessment (documented, external).

## Phase 3 — Email engine
- [x] Initial sync of the last 30 days with pagination and bounded concurrency.
- [x] Load-older pagination on demand (persisted cursor, no duplicates).
- [x] Incremental sync through `users.history.list`, processing every page before advancing cursors.
- [x] History cursor expiry → controlled resynchronization.
- [x] ~30 s polling scheduler (configurable) + manual "Sync now".
- [x] Idempotent upserts keyed by `(account_id, gmail_message_id)` / `(account_id, gmail_thread_id)`.
- [x] Retry with exponential backoff for Gmail 429/5xx; quota surfaced as actionable error.
- [x] Conversation list, safe reader, attachments, read/unread, archive, trash, move.

## Phase 4 — Smart organization
- [x] Gmail `threadId` as canonical conversation identity (sender grouping is visual only).
- [x] Deterministic category engine with recorded reason/source.
- [x] Priority: Auth detection → manual correction → ordered user rules → defaults.
- [x] Defaults order: GitHub → Social/Updates → Channels → Inbox → Others.
- [x] Category capsules (icon, label, unread count, active state) and Updates feed flag.
- [x] User rules CRUD, ordering, enable/disable, apply-to-existing, sample testing.
- [x] Manual correction (message / thread / sender / domain), undo, "Why here?".
- [x] Warning before moving likely security mail out of Auth.

## Phase 5 — OTP
- [x] Conservative detector (context + pattern + issuer), confidence levels.
- [x] In-memory extraction only; codes never persisted, logged or pushed.
- [x] Recent-window popup (default 5 min) on app open, newest first.
- [x] In-app dialog for newly detected codes while open (client polling).
- [x] One-tap copy, dismissal suppression, dedupe by message id.
- [x] Uncertain codes stay in Auth without a popup.

## Phase 6 — Email actions
- [x] Compose: To/Cc/Bcc, subject, body, attachments, validation.
- [x] Draft autosave to Gmail drafts and draft discard after send (server resume-by-id; no drafts browser UI).
- [x] Reply, reply-all, forward with quoted body.
- [x] Undo send (client-held 5–10 s delay) before the Gmail API call.
- [x] Ambiguous send timeout → verify Sent via Message-ID before retry (idempotency table).
- [x] Attachment validation (type/size) and safe download proxy.

## Phase 7 — Remaining pages
- [x] Updates feed (All/Social/Newsletters/Promotions) with open, save, archive.
- [x] Gmail-connected search with category/unread/date/attachment/sender filters and states.
- [x] Profile (account, sync status, saved, rules, about, credits, disconnect).
- [x] Settings: theme, accent, text size, density, page size, categories, OTP, notifications,
      privacy, remote images, sync, account, reset.
- [x] Desktop three-pane layout, tablet single-pane, mobile bottom nav + capsule rail.

## Phase 8 — QA
- [x] Unit tests: OTP detector (7), category engine (12), MIME builder, sanitizer/CSP, token encryption, session hashing and log redaction (13) — 32/32 pass.
- [x] Typecheck + production builds for server and client.
- [x] Migration applied to MySQL 8.4; 14 application tables verified.
- [x] Authenticated API smoke suite: 31/31 checks (health/auth boundaries, categories/counts, OTP surfacing +
      dismissal suppression, Auth security warning → move → why → undo, reader, Updates, saved, settings,
      rules, search/sync failure handling). Logs contain no OTP code, token or body text.
- [x] Negative checks: empty recipients, executable attachment and cross-origin write rejected.
- [x] README with real setup instructions; CHANGELOG.
- [ ] Live Gmail OAuth consent, fetch/history sync and send against a real mailbox — the OAuth client is
      configured locally, but no Google account has completed consent in this environment.

## Known external requirements
- Google Cloud OAuth client + consent screen (scopes `gmail.modify`, `gmail.send`, `openid email profile`).
- `gmail.modify` and `gmail.send` are restricted scopes: Google verification and a CASA
  security assessment are required before public launch. Test users work without verification.
- MySQL 8 server. `TOKEN_ENCRYPTION_KEY` must be set in production.
- A live Google test account must sign in once to exercise Gmail fetch, history sync, drafts and sending.
- `server/.env` is the canonical env file; a repository-root `.env` is only a fallback when it is absent.
