# MMails baseline audit

**Recorded:** 13 December 2026
**Repository:** existing MMails checkout (npm workspaces monorepo)
**Purpose:** preserve the state of the project *before* the local-first
transformation, for comparison in `IMPLEMENTATION_REPORT.md`.

Nothing in this document describes new work. Every statement below was checked
against the files in the repository and against the commands shown.

---

## 1. Repository shape

```text
.
├── assets/                     brand images (icon.png, favicon.ico)
├── client/                     React + Vite web application
├── server/                     Express API (Gmail OAuth, sync, send)
├── PLAN/                       product and design specifications
├── docs/superpowers/           earlier plans and specs
├── docker-compose.yml          MySQL 8 for local development
├── render.yaml                 Render backend blueprint
├── vercel.json                 Vercel routing (proxy to Render + SPA fallback)
├── start-lan.bat               LAN launcher for Windows
├── CHANGELOG.md, TODO.md, PROGRESS.md
└── MMails_production_prompt.md
```

Commands used:

```bash
find client server assets docs PLAN -type f -not -path '*/node_modules/*'
find client/src -type f | wc -l      # 45
```

There is **no `android/` directory** and no Gradle project in the baseline. The
baseline is a web application only.

---

## 2. Frontend audit

| Item | Baseline |
|---|---|
| Framework | React 18.3 (`react`, `react-dom`) |
| Build tool | Vite 6.0 |
| Language | TypeScript 5.7, `strict: true`, `noEmit` |
| Routing | `react-router-dom` 7 (`BrowserRouter`, nested routes in `App.tsx`) |
| UI library | Custom components plus `lucide-react` 0.469 icons |
| Motion | `framer-motion` 11.15 (dependency present) |
| Styling | Tailwind 3.4 with CSS custom properties in `client/src/index.css` (801 lines) |
| Design tokens | CSS variables: `--bg`, `--text-primary`, `--accent`, `--glass-fill`, `--panel-fill`, `--primary-gradient`, radius and shadow tokens |
| Icons (senders) | Optional remote lookup at `icons.duckduckgo.com/ip3/<domain>.ico`, opt-in, cached in `localStorage` |
| Auth | Server-issued opaque `HttpOnly` session cookie; OAuth handled by the server |
| Gmail | All through the server API (`client/src/lib/api.ts`) |
| State | React context (`AuthContext`, `MailContext`, `ToastContext`) |
| Local storage | `localStorage` only: appearance cache, sidebar state, sender-logo cache/consent, recent searches |
| Responsive | Mobile-first; desktop sidebar from `lg`, bottom nav below that |
| Tests | None in the client workspace; no test runner configured |

Existing visual system already covers a liquid-glass direction: backdrop blur,
refraction via SVG `feDisplacementMap` against `/media/refract-*.png`, glass
navigation pill, wallpapers, reduced-motion and reduced-transparency fallbacks.

Screens present in `client/src/pages`:

```text
HomePage (Chats / categories / thread reader)
UpdatesPage, SavedPage, SearchPage, ComposePage,
ProfilePage, SettingsPage, RulesPage,
LoginPage, OnboardingPage, AuthCompletePage
```

---

## 3. Backend audit

| Item | Baseline |
|---|---|
| Language / runtime | TypeScript on Node.js >= 20.11 |
| Framework | Express 4.21 |
| Validation | `zod` 4 |
| Database driver | `mysql2` 3.12 (default) *and* `pg` 8.23 (production path) |
| Database | MySQL 8 locally (Docker, port 3307); Supabase PostgreSQL in production |
| Migrations | `server/migrations/001..003` (MySQL) and `server/migrations/postgres/001..003` |
| OAuth | Server-side Google OAuth 2.0, PKCE S256, single-use state, `/api/auth/google/start` and `/api/auth/google/callback` |
| Tokens | Access/refresh tokens encrypted at rest with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`) |
| Sessions | Opaque token in an `HttpOnly`, `SameSite=Lax` cookie; only a hash stored |
| Gmail features | Initial sync, History API incremental sync, older-mail backfill, read, archive, trash, star, labels, search, drafts, send, attachments, threads |
| Extra features | Rule-based categories, OTP detection, saved mail, updates feed |
| Security controls | Origin checks on writes, rate limiting, body limits, `sanitize-html`, sandboxed email rendering, remote images blocked by default |
| Tests | Vitest: `classify`, `otp`, `security` — **46 tests** |
| Deployment | Render (`render.yaml`) + Vercel (`vercel.json`) |

The server never stores full message bodies; it stores metadata, settings,
rules, encrypted tokens, session hashes and send-idempotency rows. This was
stated in the README and matches the schema.

---

## 4. Android audit

**No Android project exists in the baseline.** There is:

- no `android/` directory, `build.gradle`, manifest, package name or WebView
  wrapper;
- no Capacitor or Cordova configuration;
- no native bridge, JNI code, Rust crate or NDK configuration;
- no APK packaging method.

The README listed "native Android packaging" as a roadmap item, not as existing
work. Any Android claim in the final report must therefore be new work.

---

## 5. Baseline verification (recorded)

| Check | Command | Result |
|---|---|---|
| Client typecheck | `npm run typecheck -w @mmails/web` | PASS |
| Server typecheck | `npm run typecheck -w @mmails/server` | PASS |
| Production build | `npm run build` | PASS |
| Server tests | `npm test` | PASS — 46/46 |
| Client tests | — | NOT PRESENT |

Environment used: Windows, Git Bash, Node 26.13.1, npm 11.20.0.

---

## 6. Known errors and limitations at baseline

1. **Mandatory server database.** Sessions, encrypted OAuth tokens and mail
   metadata live in MySQL/PostgreSQL. The web app cannot work without the
   Express server and its database.
2. **No offline support.** Nothing is cached except appearance settings; without
   a network the list shows an error and the reader cannot open a conversation.
3. **Sender logos depend on a third party.** When enabled, the registrable
   domain is sent to DuckDuckGo. This is a documented privacy trade-off, not a
   local feature.
4. **No application icon library.** Only Lucide UI icons and the wordmark exist.
5. **Single Gmail account per user** (MVP scope).
6. **No native Android client**, therefore no Keystore, SQLCipher or local API.
7. **No automated frontend tests.**
8. **Google verification not completed.** `gmail.modify` and `gmail.send` are
   restricted scopes; only test users can use the app.

---

## 7. Architectural constraints that shaped the transformation

- Gmail is the only source of truth for mail. Any local database is a cache plus
  a queue, never an authority.
- A hosted web application cannot have "no server": OAuth callbacks, token
  encryption and session handling need a trusted component. Removing the
  server's database would require a different product (no hosted web app), which
  is a product decision, not a code change.
- The existing design system is already glass-based. Extending it is safer and
  more consistent than introducing a second system.
- No Rust toolchain, Android SDK or NDK was installed on the build machine. Any
  Rust/Android work in this pass can be source-only and must be reported as
  unverified.
