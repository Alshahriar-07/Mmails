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
- Final PostgreSQL verification applied migrations 001-003, reran as up-to-date, and returned `database: "ok"` from `/api/health`.
- Final review fixed Gmail send retry ambiguity, account-scoped send idempotency, and poller shutdown waiting.
- Final verification: 43/43 backend tests, server/client typechecks, server/client builds, and 0 production dependency vulnerabilities.
- Fixed the Render TypeScript TS5108 failure: backend resolution now uses `module: "Node16"` with `moduleResolution: "Node16"` to retain CommonJS semantics; frontend remains on Vite's `ESNext`/`Bundler` settings.
- Verified `npm run typecheck`, `npm run build`, and `npm test` after the TypeScript config change; all passed (43 backend tests). Confirmed emitted backend JavaScript still uses CommonJS `require`.
- Did not deploy or modify any live cloud service.
- Fixed the Render workspace dependency-install issue: the blueprint now runs `npm install --include=dev` before compiling, so strict TypeScript has the server compiler and `@types` packages even with `NODE_ENV=production`.
- Confirmed `@types/cookie-parser`, `@types/cors`, `@types/express`, `@types/pg`, and `@types/sanitize-html` are declared in server devDependencies; `dotenv` is a server runtime dependency and its redundant devDependency entry was removed.
- Ran `npm install --include=dev` from the repository root and verified the server manifest matches the package-lock workspace entry. Server Node16 and client ESNext/Bundler settings remain unchanged.
- Verification after dependency/build configuration changes: `npm run typecheck` passed, `npm run build` passed, and `npm test` passed (43/43 backend tests).
- Investigated the subsequent Express TS7016 report: `@types/express` was already declared in the server workspace devDependencies and package-lock, compatible with Express 4 (`express` 4.22.3 / `@types/express` 4.17.25 installed).
- Ran `npm install` from the repository root; the workspace lockfile was already up to date. Verified `npm run typecheck` and `npm run build` pass with all server Express imports resolving. No declaration shim or strictness workaround was needed.
- Fixed the cookie-parser TS2769 mismatch: root `@types/express` 5.x was being auto-installed for the hoisted `@types/cookie-parser` peer (`*`), conflicting with Express 4 server types. The root workspace now provides `@types/express` 4.x; the server retains its Express 4 type dependency, and npm dedupes to a single `@types/express-serve-static-core` 4.19.9.
- Regenerated `package-lock.json` with root `npm install`; root/server manifests and lockfile entries match. Server, web, and full monorepo builds passed; typecheck passed; backend tests passed (43/43).
- Dependency audit after the type-resolution fix: 0 production-only vulnerabilities. Full audit still reports 6 vulnerabilities in development/test tooling; npm also warns that four esbuild install scripts are not approved. No forced audit fix was run.
- Audited the `POOLER_HOST` startup failure: the literal is absent from tracked configuration and local environment files. The error indicates Render's manually supplied `DATABASE_URL` contains that placeholder; `render.yaml` does not set a host.
- Added fail-fast PostgreSQL URI/placeholder validation before startup reaches migrations, reject disabled PostgreSQL TLS in production, and set a 10-second connection timeout for startup migrations.
- Documented the exact Supabase Session Pooler URI format and Render database variables. Verified the server pool against a disposable local PostgreSQL 17 container; this is not Supabase verification.
- Current verification: `npm test` passed (46/46), `npm run typecheck` passed for both workspaces, and `npm run build` passed for both workspaces. No Render or Supabase connection was attempted and no live service was changed.
