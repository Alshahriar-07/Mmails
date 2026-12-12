# MMails Production Readiness Progress

## 2026-12-12

- Completed a focused audit of backend, database, OAuth, sessions, migrations, Gmail, and proxy surfaces.
- Baseline verification passed: 32 backend tests, server/client typechecks, and server/client production builds.
- Confirmed the runtime is currently MySQL 8 via `mysql2`; no `pg` dependency or PostgreSQL migration exists.
- Confirmed OAuth login start is `/api/auth/google/start` and callback is `/api/auth/google/callback`.
- Confirmed no Vercel routing file or `PROGRESS.md` existed.
- Chose the dual-dialect implementation: preserve local MySQL, add Supabase PostgreSQL for production.
- Added `pg`, a PostgreSQL pool and SQL dialect adapter with PostgreSQL placeholders, upserts, insert-ignore, time expressions and conditional expressions.
- Added repeatable PostgreSQL migrations with RLS and no public policies.
- Added a read-only-source/insert-only MySQL-to-PostgreSQL copy script.
- Added Render runtime configuration, Vercel routing configuration, production environment validation and example environment files.
- Added PostgreSQL advisory locking for the Gmail poller and production Origin/CSRF enforcement.
- Updated deployment documentation and targeted dependency vulnerabilities.
- Verified 40/40 backend tests, server/client typechecks, server/client builds, and 0 production dependency vulnerabilities.
- Applied PostgreSQL migrations twice to a temporary local PostgreSQL 17 container; the repeat run was up-to-date.
- Verified local `/api/health` returned `database: "ok"` against PostgreSQL.
- Did not deploy, push, or modify any live cloud service.
