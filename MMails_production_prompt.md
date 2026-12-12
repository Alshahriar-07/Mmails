# MMails: production readiness (do not deploy)

Act as a senior full-stack, DevOps and security engineer. Prepare the existing MMails project for production. Target: Vercel (frontend), Render (backend), Supabase PostgreSQL, Gmail API, Google OAuth 2.0, GitHub.

## Rules
- Do not deploy, create cloud resources, push secrets or change live services.
- Do not rebuild from scratch, remove working features or add mock data.
- Local development must keep working (web 5173, API 4000, LAN where possible).
- Never print secrets. Never claim something is tested when it was not.
- Work phase by phase and continue without asking, except for data loss risk, paid services or missing facts that only I know. Keep progress in PROGRESS.md.

## 1. Audit
Read the whole repo: entry points, build and start commands, database, migrations, auth, Gmail sync, env usage, attachments, tests. Report the real state and a short plan.

## 2. MySQL to PostgreSQL
- Convert all SQL, types, upserts, transactions, indexes, constraints and session/token storage.
- Write PostgreSQL migrations and a safe, repeatable data transfer script from MySQL.
- Use `DATABASE_URL` and `DATABASE_SSL` (Supabase session pooler). Add `SUPABASE_URL` only if code reads it.
- Test on a real PostgreSQL. Keep the MySQL code until that passes.
- Keep the Supabase Data API from exposing tables: enable RLS with no public policies, or disable the API.

## 3. Environment
Create `.env.example`, `.env.development.example`, `.env.production.example` with only variables the code reads. Validate at startup with clear errors. Ignore real `.env*` files in Git.

## 4. Hosting and sessions
- Proxy `/api/*` from Vercel to Render in `vercel.json`, before the SPA fallback, so cookies are first-party. The OAuth callback also uses the Vercel domain.
- HttpOnly, Secure, SameSite cookies; CSRF protection; session expiry and rotation; no wildcard CORS.
- Render: PORT, 0.0.0.0, health check, graceful shutdown, structured logs with redaction, rate limits, timeouts.
- Run exactly one Gmail poller with a database lock. Add a separate worker only if needed.
- Attachments stay in Gmail; nothing permanent on local disk. Test a 10 MB send through the proxy.

## 5. Gmail and security
- Verify initial and incremental sync, pagination, duplicate-safe upserts, backoff, quota errors, token refresh and revoked access.
- Audit state and PKCE, token encryption, XSS and email HTML sanitization, remote image tracking, injection, IDOR, open redirects, request limits and dependencies.
- Request the narrowest Gmail scopes that the features need, and list each with its reason.

## 6. Error pages
Make a separate, designed page or state for each, matching the app UI, light and dark, mobile first:
- 400 bad request, 401 session expired, 403 no permission, 404 not found, 408 timeout
- 429 too many requests (show when to retry), 500 server error, 502/503 service unavailable
- Offline, maintenance, server waking up
- Google sign-in cancelled, sign-in failed, Gmail access revoked
- A global crash screen (error boundary)

Each says what happened in plain words and gives one clear action. Never show stack traces or internal details. The API returns correct status codes. Note where the SPA fallback cannot return a real HTTP 404 and handle it (noindex at least).

## 7. Legal and trust pages
Public, no login needed, linked from the home page, login screen, footer and Settings:
- `/` public home page that explains what MMails does
- `/privacy` Privacy Policy
- `/terms` Terms of Service
- `/cookies` Cookie Policy
- `/acceptable-use`
- `/data-deletion` how to disconnect Google and delete account and data
- `/contact` support and privacy contact
- `/security` how to report a vulnerability
- `/licenses` open source, font, icon and image credits

Requirements:
- Write them from what the code really does. The Privacy Policy lists Google data accessed, why, where stored, retention, deletion, every third party (Vercel, Render, Supabase, Google, any logo service) and Google API Services User Data Policy compliance including Limited Use.
- No selling data, advertising use or AI training on Gmail data unless I say so, and verify the code agrees.
- Build real account deletion and data deletion, including token revocation. Test it.
- Do not invent facts. Ask me for: operator legal name, country, address, contact email, domain, minimum age, retention periods, governing law. Use visible placeholders until then, and block the production build if any remain.
- List the data protection laws that may apply to my country and my users, and what a lawyer should check. Mark all legal text as a draft needing legal review.
- Check that every wallpaper, font, icon and brand logo is licensed for this use. Replace any that is not.
- Do not use Google or Gmail branding in a way that suggests endorsement.

## 8. Cookie consent
- First inventory every cookie, local storage key and third-party request.
- If all are strictly necessary, show a short dismissible notice linking to `/cookies`.
- If anything is not (analytics, third-party logos, and so on), show Accept, Reject and Choose with equal prominence. Load nothing optional before consent. Allow changing the choice later.

## 9. Google verification preparation
Document OAuth consent setup, Gmail API activation, redirect URIs, test users, domain ownership on a custom domain I own, scope justifications, demo video script and the restricted scope security assessment.

## 10. Verify and document
Run typecheck, tests and build. Check startup, migrations, health, auth boundaries, every error page, legal links, consent behaviour, account deletion and mobile layout. Separate mocked tests from real integration tests. Update README with setup, deployment steps, env reference, troubleshooting and a launch checklist.

## Final report
Implemented, tested locally, not verified, information you need from me, external setup left, and legal or policy risks still open.
