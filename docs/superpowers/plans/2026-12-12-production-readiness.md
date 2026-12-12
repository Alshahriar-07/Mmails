# MMails Production Readiness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the existing MMails codebase deployable to Render, Vercel, and Supabase PostgreSQL while preserving MySQL local development and Gmail behavior.

**Architecture:** Add a dual-dialect database adapter selected by `DATABASE_URL`; PostgreSQL uses `pg` and Session Pooler settings, while absent `DATABASE_URL` preserves `mysql2` and MySQL migrations. Centralize dialect SQL adaptation, add PostgreSQL migrations and data migration tooling, then harden runtime/proxy/auth/security and document dashboard values.

**Tech Stack:** Node.js 20, Express, TypeScript, `mysql2`, `pg`, Vitest, Vite, Supabase PostgreSQL, Render, Vercel.

**Spec:** `docs/superpowers/specs/2026-12-12-production-readiness-design.md`

## Global Constraints

- Do not deploy or modify live cloud services.
- Do not create paid resources or expose/push secrets.
- Preserve existing MySQL development and Gmail features.
- Use only `DATABASE_URL` and `DATABASE_SSL` for Supabase PostgreSQL configuration.
- Never change `TOKEN_ENCRYPTION_KEY` automatically.
- `/api/auth/google/start` is login start; `/api/auth/google/callback` is the OAuth callback.
- Production public origin: `https://mmails.vercel.app`; public API origin: `https://mmails.vercel.app/api`.
- Production callback: `https://mmails.vercel.app/api/auth/google/callback`.

## Review Focus

- Missing database URL in production must fail startup clearly, without falling back to localhost MySQL.
- Session Pooler URL must support TLS and do not hardcode host/port/username.
- OAuth callback/cookies: callback URL is `/callback`, not `/start`; cross-origin state and handoff remain single-use.
- Poller: more than one Render worker must never run simultaneous Gmail polling.
- Send timeout: an ambiguous send result must be resolved before retrying, and idempotency remains stable.

---

### Task 1: Add dialect tests and PostgreSQL pool support

**Files:**
- Modify: `server/src/config/env.ts`
- Modify: `server/src/db/pool.ts`
- Modify: `server/src/db/migrate.ts`
- Modify: `server/package.json`
- Test: `server/tests/security.test.ts`

**Interfaces:**
- Consumes: `DATABASE_URL`, `DATABASE_SSL`, existing `DB_*`.
- Produces: `getPool()`, `query()`, `queryOne()`, `execute()`, `withTransaction()`, `pingDatabase()`, `closePool()` with a result shape containing `affectedRows`.

- [ ] **Step 1: Write a failing test** for PostgreSQL placeholder conversion and dialect-specific current timestamp/interval conversion.
- [ ] **Step 2: Run `npm run test -w @mmails/server`** and confirm the new test fails because the adapter function is absent.
- [ ] **Step 3: Add `pg` dependency** with `npm install pg -w @mmails/server && npm install -D @types/pg -w @mmails/server`.
- [ ] **Step 4: Add `DATABASE_URL` and `DATABASE_SSL` to env parsing**; select PostgreSQL only when `DATABASE_URL` is present. Production requires a URL.
- [ ] **Step 5: Implement dialect-aware SQL preparation** for `?` placeholders, `NOW(3)`, `NOW()`, and `INTERVAL ? SECOND/MINUTE`.
- [ ] **Step 6: Implement `pg.Pool` production mode** with Session Pooler URL and TLS controlled by `DATABASE_SSL`, and keep `mysql2` fallback mode.
- [ ] **Step 7: Implement an execute result** with `affectedRows` in both dialects.
- [ ] **Step 8: Run backend tests** and confirm the dialect tests pass.

### Task 2: Add PostgreSQL migrations and RLS

**Files:**
- Create: `server/migrations/postgres/001_init.sql`
- Create: `server/migrations/postgres/002_oauth_handoff.sql`
- Modify: `server/src/db/migrate.ts`
- Test: `server/tests/security.test.ts`

- [ ] **Step 1: Write a migration test or validation script** that rejects MySQL-only constructs in PostgreSQL migration files.
- [ ] **Step 2: Run the validation and confirm it fails** while PostgreSQL migration files are absent.
- [ ] **Step 3: Create repeatable PostgreSQL schema migrations** preserving every MySQL table, relationship and unique constraint.
- [ ] **Step 4: Use constrained text values instead of MySQL `ENUM`, `JSONB`, `TIMESTAMPTZ`, `SMALLINT` booleans and standard PostgreSQL indexes.
- [ ] **Step 5: Create `schema_migrations` and use PostgreSQL advisory transaction lock `pg_advisory_xact_lock`.
- [ ] **Step 6: Enable RLS on every application table and create no public/Data API policies.
- [ ] **Step 7: Run migration validation and local PostgreSQL migration if Docker/PostgreSQL is available.**

### Task 3: Convert incompatible application SQL

**Files:**
- Modify: `server/src/routes/auth.ts`
- Modify: `server/src/services/accounts.ts`
- Modify: `server/src/services/category-service.ts`
- Modify: `server/src/services/messages.ts`
- Modify: `server/src/services/otp-service.ts`
- Modify: `server/src/services/rules.ts`
- Modify: `server/src/services/send.ts`
- Modify: `server/src/services/sessions.ts`
- Modify: `server/src/services/settings.ts`
- Modify: `server/src/services/sync.ts`
- Modify: `server/src/services/sync-scheduler.ts`
- Modify: `server/src/services/tokens.ts`
- Test: `server/tests/security.test.ts`

- [ ] **Step 1: Write failing adapter tests** for `INSERT IGNORE`, upserts and placeholder conversion used by existing SQL.
- [ ] **Step 2: Run tests and confirm failure** for the unsupported PostgreSQL forms.
- [ ] **Step 3: Implement PostgreSQL rewrites** for existing `INSERT IGNORE` and `ON DUPLICATE KEY UPDATE` statements.
- [ ] **Step 4: Convert `NOW(3)`, MySQL interval syntax and boolean parameter conventions** through the dialect adapter.
- [ ] **Step 5: Replace direct `affectedRows` assumptions** with the dialect-neutral execute shape.
- [ ] **Step 6: Run backend tests and typecheck** in MySQL-compatible mode.

### Task 4: Add safe MySQL-to-PostgreSQL migration script

**Files:**
- Create: `server/src/db/migrate-mysql-to-postgres.ts`
- Modify: `server/package.json`
- Test: `server/tests/security.test.ts`

- [ ] **Step 1: Write a failing test** that verifies migration order and conflict behavior are encoded as insert-only operations.
- [ ] **Step 2: Run tests and confirm failure** because the script is absent.
- [ ] **Step 3: Implement source MySQL configuration from existing `DB_*` variables** and target PostgreSQL configuration from `DATABASE_URL`.
- [ ] **Step 4: Read tables in dependency order** and insert rows with `ON CONFLICT DO NOTHING`; do not truncate, update or delete.
- [ ] **Step 5: Add `migrate:mysql-to-postgres` npm script** and clear one-record-per-table progress logs without secrets.
- [ ] **Step 6: Run script in `--help`/dry-run mode** and backend tests.

### Task 5: Add Render runtime and poller lock

**Files:**
- Modify: `server/src/index.ts`
- Modify: `server/src/app.ts`
- Modify: `server/src/services/sync-scheduler.ts`
- Modify: `server/src/db/pool.ts`
- Test: `server/tests/security.test.ts`

- [ ] **Step 1: Write failing tests** for health degraded state and advisory lock behavior where practical.
- [ ] **Step 2: Run tests and confirm failure** if runtime helpers are absent.
- [ ] **Step 3: Ensure `HOST=0.0.0.0` and `PORT` are accepted** and production startup refuses missing database/OAuth secrets when required.
- [ ] **Step 4: Add database reconnect/backoff at startup** and keep `/api/health` reachable for degraded database state.
- [ ] **Step 5: Implement graceful HTTP/database shutdown** for `SIGTERM` and `SIGINT`.
- [ ] **Step 6: Acquire a PostgreSQL advisory lock before poller startup** and release it at shutdown; MySQL retains the existing in-process behavior.
- [ ] **Step 7: Run tests, typecheck and build.**

### Task 6: Add Vercel routing and OAuth production configuration

**Files:**
- Create: `vercel.json`
- Modify: `server/src/lib/origins.ts`
- Modify: `server/src/app.ts`
- Modify: `server/src/routes/auth.ts`
- Modify: `server/src/services/sessions.ts`
- Test: `server/tests/security.test.ts`

- [ ] **Step 1: Write failing tests** for allowed production origin, callback URL, secure cookie settings and same-origin state-changing requests.
- [ ] **Step 2: Run tests and confirm failure** before implementation.
- [ ] **Step 3: Create `vercel.json`** proxying `/api/:path*` to `RENDER_BACKEND_URL` before SPA fallback.
- [ ] **Step 4: Set explicit frontend origin `https://mmails.vercel.app` and API public URL `https://mmails.vercel.app/api`** in production templates.
- [ ] **Step 5: Set production cookie secure/SameSite behavior** and preserve same-origin Vercel proxy cookies.
- [ ] **Step 6: Keep state and handoff single-use/expiring and block open redirects.
- [ ] **Step 7: Run tests and typecheck.**

### Task 7: Complete environment and security templates

**Files:**
- Modify: `.env.example`
- Create: `.env.development.example`
- Create: `.env.production.example`
- Modify: `.gitignore`
- Modify: `server/src/config/env.ts`
- Test: `server/tests/security.test.ts`

- [ ] **Step 1: Write failing startup-validation tests** for missing production `DATABASE_URL`, OAuth credentials and encryption key.
- [ ] **Step 2: Run tests and confirm failure** for missing validation.
- [ ] **Step 3: Create development examples for `localhost:5173`, `localhost:4000`, and MySQL defaults.
- [ ] **Step 4: Create production examples** using placeholders for Supabase Session Pooler, Google, Render, and Vercel values.
- [ ] **Step 5: Ensure `.gitignore` ignores `.env*` while allowing `*.example` files.
- [ ] **Step 6: Validate required variables at startup and never log values.
- [ ] **Step 7: Run security tests and dependency audit.**

### Task 8: Add Gmail and reliability regression checks

**Files:**
- Modify: `server/src/services/gmail/client.ts`
- Modify: `server/src/services/sync.ts`
- Modify: `server/src/services/send.ts`
- Test: `server/tests/security.test.ts`

- [ ] **Step 1: Add tests** for request backoff, revoked/401 handling, and send ambiguity using real helper behavior.
- [ ] **Step 2: Run tests and confirm the missing behaviors fail** before implementation.
- [ ] **Step 3: Preserve History pagination, initial sync, older sync, upserts and attachment access.
- [ ] **Step 4: Preserve refresh and revoked-access handling.
- [ ] **Step 5: Preserve ambiguous-send verification and idempotency.
- [ ] **Step 6: Run tests and report live Gmail tests not performed unless credentials are available.**

### Task 9: Update documentation

**Files:**
- Modify: `README.md`
- Create: `PROGRESS.md`
- Modify: `docs/superpowers/plans/2026-12-12-production-readiness.md`

- [ ] **Step 1: Replace MySQL-only architecture/getting-started content** with dual MySQL/PostgreSQL setup.
- [ ] **Step 2: Document Supabase project reference, Session Pooler URL, `DATABASE_SSL=true`, migration and RLS steps.
- [ ] **Step 3: Document Render build/start/health variables and exact OAuth callback.
- [ ] **Step 4: Document Vercel routing and required environment values.
- [ ] **Step 5: Add troubleshooting and production launch checklist.
- [ ] **Step 6: Keep `PROGRESS.md` concise and evidence-based.

### Task 10: Run the final verification suite

**Files:**
- No source changes unless verification exposes a regression.

- [ ] **Step 1: Run `npm test`, `npm run typecheck`, and `npm run build`.
- [ ] **Step 2: Run PostgreSQL migration validation and local PostgreSQL migration if Docker/PostgreSQL is available.
- [ ] **Step 3: Run API health check locally with a MySQL or PostgreSQL test instance.
- [ ] **Step 4: Run dependency audit and report high/critical findings.
- [ ] **Step 5: Review git diff and confirm no live service configuration or secrets were changed.
