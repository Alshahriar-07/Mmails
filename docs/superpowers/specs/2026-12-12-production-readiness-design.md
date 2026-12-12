# MMails Production Readiness Design

## Intent

Prepare the existing MMails application for Supabase PostgreSQL, Render, and Vercel without rebuilding it or changing live services.

## Approach

Use a dual-dialect database adapter. `DATABASE_URL` selects PostgreSQL production mode; absent `DATABASE_URL`, the existing `DB_*` MySQL settings remain the local development path. PostgreSQL uses `pg` with Supabase Session Pooler TLS settings. MySQL remains supported through `mysql2`.

The alternative of PostgreSQL-only now would break the documented Docker/MySQL workflow. A full rewrite would be unnecessary and risky.

## Goals

- Preserve existing application data structures and Gmail features.
- Add safe PostgreSQL migrations and a read-source/write-target MySQL migration tool.
- Keep encryption-key compatibility and all existing encrypted token formats.
- Add Vercel proxy, production OAuth callback, secure cookies, CORS, origin and CSRF protections.
- Add Render health/shutdown/database recovery and one-active-poller guarantees.
- Document exact dashboard values and launch checks.

## Non-goals

- Deploy to Render, Vercel, Supabase, or Google Cloud.
- Publish live credentials or change live cloud configuration.
- Rebuild the frontend or remove MySQL development support.
- Change the Gmail encryption key or migrate encrypted values.

## Database

- Add `pg` and keep `mysql2` for local development.
- Add `DATABASE_URL` and `DATABASE_SSL`; production requires `DATABASE_URL`.
- Supabase Session Pooler values are supplied from the user's dashboard. The repository must not invent host, port, or username.
- Store PostgreSQL enums as constrained text values or PostgreSQL `CHECK` constraints; preserve JSON as `JSONB`; timestamps as `TIMESTAMPTZ`; booleans as `SMALLINT` for common SQL compatibility.
- Centralize placeholder conversion and the few incompatible SQL constructs rather than rewriting unrelated services.
- PostgreSQL migration history uses `schema_migrations`; migration files are repeat-safe and transaction-aware.
- Enable RLS on application tables, with no public/Data API policies.
- The MySQL-to-PostgreSQL script reads MySQL only and inserts missing PostgreSQL rows; it uses `ON CONFLICT DO NOTHING` and never deletes or truncates.

## Runtime

- The server listens on `0.0.0.0:${PORT}` and accepts Render's dynamic `PORT`.
- `/api/health` is the Render health check and reports database availability.
- Startup validates required production variables and database connectivity.
- Shutdown stops the scheduler, closes HTTP connections, and closes the database pool.
- Structured logging continues to redact secrets, tokens, HTML, OTP values and bearer/JWT formats.
- PostgreSQL advisory lock `pg_try_advisory_lock` guarantees one Gmail poller across Render instances.
- Gmail state remains in the database and Gmail remains the attachment authority.

## Authentication

- OAuth login start remains `/api/auth/google/start`.
- OAuth callback is `/api/auth/google/callback`; production proxy target is `https://mmails.vercel.app/api/auth/google/callback`.
- Registered Google Authorized redirect URI is exactly `https://mmails.vercel.app/api/auth/google/callback`.
- Production cookie is HttpOnly, Secure, SameSite=Lax, with origin validation and state/PKCE single use.
- State-changing API requests require explicit same-allowed-origin validation; no wildcard production CORS origin.
- OAuth handoff and session behavior remain single-use and expiring.

## Vercel

- `vercel.json` proxies `/api/:path*` to the Render HTTPS origin before the SPA rewrite.
- Proxy rules preserve HTTP methods, headers, bodies and Set-Cookie cookies.
- No live cloud service is modified or contacted during implementation.
