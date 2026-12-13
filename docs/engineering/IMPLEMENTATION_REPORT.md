# MMails local-first transformation — engineering report

**Date:** 13 December 2026
**Scope:** the existing MMails repository, transformed in place
**Not done, by instruction:** the final APK was not built; nothing was deployed.

---

## A. Executive summary

This pass added a real local-first layer to the existing web client, a genuine
bundled brand-icon library, and the complete source of an Android local backend
(Rust + SQLite/SQLCipher + loopback HTTP on port 4000) with a locked-down Kotlin
WebView shell.

What changed in behaviour:

- The web client now writes browsed conversation lists, opened conversations,
  drafts and queued mailbox changes to **IndexedDB**, and reads them back when
  the network is unavailable.
- Mailbox actions (read, star, archive, trash, restore) apply locally first.
  When offline they enter a durable outbox and replay on reconnect, in order,
  with de-duplication and idempotency for sends.
- Sender icons are now resolved **locally** from 557 bundled brand marks using a
  strict domain map. The previous third-party icon lookup was removed.
- Drafts are written locally before Gmail, and a message sent while offline is
  queued with a stable idempotency key instead of failing.

What did **not** change, and is reported honestly:

- The hosted web backend still owns sessions, encrypted OAuth tokens and mail
  metadata in MySQL/PostgreSQL. The requirement "no cloud database at all"
  conflicts with the requirement "keep the hosted web app working"; keeping the
  server's metadata store was the only safe option. The client no longer depends
  on it for *reading* mail, but a hosted multi-user OAuth service still needs a
  trusted store for credentials.
- The Rust backend and Android shell have **not been compiled or run**. No Rust
  toolchain, Android SDK, NDK or Gradle project exists on the build machine.
  Gmail operations in the Rust API answer `501 native_auth_required` instead of
  pretending to work.
- The existing liquid-glass design system was extended (brand icon tiles,
  offline/pending states, local-data settings). A full redesign of every screen
  was **not** done in this pass.

---

## B. Original architecture vs new architecture

| Layer | Before | After (web) | After (Android, source only) |
|---|---|---|---|
| UI | React 18 + Vite | same, with new local-first states | same bundle, loaded from loopback |
| Client data access | direct `fetch('/api')` | repository + platform adapter | repository over `http://127.0.0.1:4000/api` |
| Client persistence | `localStorage` preferences | IndexedDB cache + outbox + drafts, `localStorage` for small prefs | encrypted SQLite behind the local API |
| Icons | Lucide + optional DuckDuckGo lookup | 557 bundled SVGs, local domain match | same bundled SVGs |
| Server | Express + MySQL/Postgres | unchanged | Rust (Axum) on loopback, SQLCipher |
| Auth | server cookie + Google OAuth | unchanged | planned native Google sign-in; not implemented |

---

## C. Frontend report

### New modules

| File | Purpose |
|---|---|
| `client/src/data/contracts.ts` | Versioned local contracts (`CONTRACTS_VERSION = 1`) and runtime validators for cached threads, details, outbox entries and compose payloads |
| `client/src/data/idb.ts` | Promise wrapper over IndexedDB, store/index creation, version upgrades, one-shot corruption recovery, quota detection |
| `client/src/data/local-store.ts` | Account-scoped reads/writes: thread pages, conversation details, optimistic patches, outbox, local drafts, export/import, storage status |
| `client/src/data/platform.ts` | Web vs Android detection, API base URL, in-memory local token, connectivity check |
| `client/src/data/mail-repository.ts` | Read-through cache, offline queue, ordered replay, draft saving |
| `client/src/lib/icons/index.ts` | Strict local sender-domain icon resolver |
| `client/src/lib/icons/registry.generated.ts` | Generated registry (557 entries, 384 domain mappings) |

### Changed screens and components

- **Home list** — loads through the repository, shows a saved-mail notice with
  the cache age, and a pending-change banner with a manual "Sync now".
- **Reader** — loads through the repository, marks read through the queue, shows
  a saved-copy notice when the cache was used.
- **Compose** — autosaves to local storage first, then Gmail; queues a send when
  offline (or when the request fails with a network error) using the same
  idempotency key on every retry.
- **App shell** — offline and queued-change banners driven by `MailContext`
  instead of ad-hoc listeners.
- **Settings** — new local-data section: saved-mail count, clear saved mail,
  export/restore backup, plus a static statement that icons are bundled.
- **Avatar** — renders a bundled brand icon on a light glass tile, with initials
  fallback. No remote image request for logos.

### Preserved features

Categories, rules, OTP card, search, updates, saved mail, profile, onboarding,
thread reader, attachments, inline images, undo send, appearance settings,
reduced motion and reduced transparency all keep their existing implementation.
No route, component or API call was removed except the remote logo lookup.

### Design system

The existing tokens remain the single source of truth. One addition:

```css
.avatar-brand { padding: 18%; background: linear-gradient(160deg, #fff, #ecf4f3); ... }
```

The tile exists because bundled brand paths are a single dark colour: a light
tile keeps one asset legible in both themes and keeps the icon in the same glass
material family (highlight inset, soft tinted shadow).

**Not verified visually.** No browser render was reviewed in this pass, so the
tile proportions and the new banners are unconfirmed by inspection.

---

## D. Rust backend report

Path: `android/rust-core/`

| Item | Value |
|---|---|
| Edition | Rust 2021 |
| Web framework | Axum 0.7 |
| Runtime | Tokio 1 (2 worker threads, dedicated OS thread) |
| Serialisation | Serde + serde_json |
| Database | `rusqlite` 0.31 with `bundled-sqlcipher-vendored-openssl` |
| JNI | `jni` 0.21, Android target only |
| Static assets | `tower-http` `ServeDir`, SPA fallback to `index.html` |
| Limits | 12 MiB request body, 120 requests/second loopback rate window |
| Bind | `127.0.0.1:4000` only |

### Implemented in source

- SQLCipher key setup before the first statement, WAL journal, foreign keys,
  versioned migrations table, `quick_check` integrity verification.
- Schema v1: accounts, threads, messages, drafts, outbox, settings, sync_state —
  with account, timeline, category and status indexes.
- API: `GET /api/health`, `GET/POST /api/accounts`,
  `DELETE /api/accounts/:id`, `GET /api/emails`, `GET /api/emails/:id`,
  `GET /api/threads/:id`, `PATCH /api/emails/:id/read`,
  `PATCH /api/emails/:id/star`, `GET /api/search`, `GET/PATCH /api/settings`,
  `GET /api/storage/status`, and stand-ins for `sync`, `send` and `drafts` that
  return a structured `501 native_auth_required`.
- Guard middleware: token check (header or `HttpOnly` cookie), `Host` allowlist,
  loopback `Origin` allowlist, per-second rate limit, constant-time token compare.
- JNI: `nativeStart`, `nativeStop`, `nativeIsRunning`, with a 5-second loopback
  readiness probe so a port conflict is reported to Kotlin, not hidden.
- Kotlin: Keystore-wrapped database key (AES-256-GCM, non-exportable wrapping
  key), per-launch token, WebView hardening (no file access, no universal
  access, no mixed content, external links leave the app, token in an
  `HttpOnly; SameSite=Strict` cookie), manifest and network security config.

### Not done

- **Not compiled.** `cargo` and `rustc` are not installed on the build machine.
- **No Rust tests executed.** Three unit tests exist in `keystore.rs`; they are
  unrun.
- Gmail sync/send/draft calls are intentionally not implemented in Rust: they
  need a native Google auth token, and implementing them without compiling or
  testing would be fabrication.
- No Gradle project or wrapper.

---

## E. Database migration report

### Web

- IndexedDB database `mmails-local`, version 2.
- Stores: `threads`, `details`, `outbox`, `drafts`, `kv`, with `accountId` and
  `status` indexes.
- Upgrades run inside `onupgradeneeded` from any older version.
- If the database cannot be opened, it is deleted once and recreated; the cache
  is rebuildable from Gmail, so no user data is lost.
- Thread pages are pruned to the 5 newest per list signature.
- Every write is account-scoped, so switching accounts cannot show another
  account's cache.
- Export/import validates `contractsVersion` and every record before writing.

### Android

- SQLCipher file at `<files>/mmails/mmails.db`.
- Key: 32 random bytes generated on first run, wrapped by an Android Keystore
  AES key, stored only as ciphertext + IV in private preferences.
- Migration runner is transactional; a failed migration rolls back and leaves
  the previous schema in place.
- `integrity_ok()` and a startup `quick_check` cover corruption.

### Server-side data

The existing MySQL/PostgreSQL schema, migrations and rows were **not modified,
migrated or deleted**. There is no local importer for its metadata, because the
authoritative copy remains Gmail and the server store only holds tokens,
sessions, settings and thread metadata that the client rebuilds on sync.

### Encryption honesty

Web IndexedDB is **not** encrypted. It relies on the browser's storage
protection and the device lock. It is not equivalent to Android Keystore-backed
SQLCipher, and the UI does not claim otherwise.

---

## F. OAuth and Gmail report

| Item | Status |
|---|---|
| Web OAuth | Unchanged: server-side Google OAuth 2.0 with PKCE S256 |
| Android OAuth | **Not implemented.** Requires an Android OAuth client with package `app.mmails` and registered signing fingerprints |
| Token storage (web) | Encrypted at rest on the server; never sent to the browser |
| Token storage (Android) | Designed as memory-only in Rust; pending native auth |
| Gmail features | All existing features preserved on the web path |
| Scopes | Unchanged: `openid`, `email`, `profile`, `gmail.modify`, `gmail.send` |
| Verification | `gmail.modify` and `gmail.send` are restricted; Google verification and a security assessment are still required for public launch |

No Google Cloud Console values were changed. No OAuth flow was executed in this
pass, so no live Gmail operation was tested.

---

## G. Icon library report

Generated by `scripts/icons/build-icon-library.mjs`, verified independently by
`scripts/icons/validate-icon-library.mjs`.

| Metric | Verified value |
|---|---|
| Bundled SVG assets | **557** |
| Unique asset contents (SHA-256) | **557** |
| Duplicate assets | 0 |
| Missing files | 0 |
| Broken SVGs | 0 |
| Categories | 18 |
| Brands with trusted domain mappings | 291 |
| Domain mappings | 384 |
| Total asset size | 2.0 MB |
| Source | simple-icons 16.41.0, CC0-1.0 |
| Fallback | generated initials avatar |

Category directories: `technology`, `development`, `communication`, `social`,
`productivity`, `entertainment`, `media`, `finance`, `shopping`, `cloud`, `ai`,
`security`, `gaming`, `travel`, `education`, `health`, `food`, `automotive`.

### Domain matching rules (tested)

- Case and trailing-dot normalisation; plain ASCII DNS names only.
- Exact domain or subdomain of a mapped domain, with label boundaries.
- `github.com.attacker.example`, `notgithub.com` and `github.co` do **not**
  match GitHub.
- Free-mail providers (Gmail, iCloud, Outlook, Proton, …) never resolve to a
  company brand.
- The display name is ignored; only the address is parsed.

### Licensing

`docs/engineering/icon-attribution.md` records the source, the CC0 dedication of
the SVG data, and that all marks remain trademarks of their owners, used only to
identify the sender. `docs/engineering/icon-inventory.json` and
`icon-inventory-verified.json` hold the machine-readable inventory.

### Limitation

The current simple-icons release has withdrawn several company marks for
trademark reasons (for example Microsoft, Outlook, Amazon, LinkedIn, Twitter,
Adobe, OpenAI). Those senders fall back to initials. The build log lists every
skipped candidate instead of substituting a fabricated logo.

---

## H. Design report

- Liquid-glass material, refraction filters, wallpapers, focus rings, motion
  durations and reduced-motion/reduced-transparency fallbacks are unchanged.
- New material: `.avatar-brand` light glass tile for bundled marks.
- New states: offline banner, queued-change banner, saved-mail notice in the
  list and reader, local-data settings block.
- Typography, spacing and radius tokens are untouched; no one-off values were
  added beyond the tile padding and gradient.
- Animations: existing CSS transitions only. No continuous animation was added.
- Performance: icons load lazily as `<img loading="lazy">`; no 557-icon sprite or
  startup import.

**No pixel review was performed.** This section describes implemented CSS and
markup, not observed rendering.

---

## I. Security report

### Added or verified

- Local API token is 32 random bytes, delivered to the WebView as an `HttpOnly;
  SameSite=Strict` cookie, never exposed to page JavaScript, never logged.
- Database key is wrapped by Android Keystore; only ciphertext is stored.
- Rust guard rejects wrong token, non-loopback `Host`, non-loopback `Origin`,
  oversized bodies and request floods.
- Loopback-only bind: `127.0.0.1`, never `0.0.0.0`.
- Cleartext HTTP allowed only for `127.0.0.1`/`localhost` in the Android network
  security config.
- WebView: JavaScript enabled (required), file and content access disabled,
  universal access disabled, mixed content blocked, popups blocked, external
  links opened outside the app.
- Icon resolution is fully local; the DuckDuckGo lookup and its consent flow
  were removed.
- Queued sends reuse one idempotency key, so a retry cannot double-send.
- Cached data is account-scoped; `clearAccountCache` removes it on demand.

### Remaining risks

1. Web IndexedDB is unencrypted and readable by same-origin script. The app has
   no CSP yet, so an injected script could read the cache. This is the highest
   remaining web risk.
2. Any process on the device that obtains the loopback token could call the API.
   The token is memory-only and per launch, but loopback is not a trust boundary
   by itself.
3. Cached HTML email bodies can contain remote resources; the existing
   remote-image blocking and sandboxed iframe remain the control.
4. The hosted server still stores metadata in a cloud database. This is a real
   privacy difference from the "no cloud database" objective and is documented,
   not glossed over.

---

## J. Test report

Environment: Windows, Git Bash, Node 26.13.1, npm 11.20.0.
No Rust toolchain, Android SDK or NDK is installed.

| Test | Result | Evidence |
|---|---|---|
| Frontend typecheck | **PASS** | `npx tsc --noEmit` in `client/`, exit 0 |
| Frontend production build | **PASS** | `npm run build -w @mmails/web`, 1991 modules, exit 0 |
| Frontend unit tests | **PASS** | `npx vitest run` in `client/` — 18/18 |
| Icon domain matching | **PASS** | 12 tests in `client/tests/icons.test.ts` |
| Contract validation | **PASS** | 6 tests in `client/tests/contracts.test.ts` |
| Server tests | **PASS** | `npm test` — 46/46 (baseline unchanged) |
| Icon inventory | **PASS** | `node scripts/icons/validate-icon-library.mjs`, `pass: true`, 557/557 unique, 0 duplicates |
| Rust unit tests | **BLOCKED** | `cargo` is not installed |
| Rust compilation | **BLOCKED** | no Rust toolchain / NDK |
| Android source checks | **BLOCKED** | no Android SDK, Gradle wrapper or project |
| Browser offline flow (list → reload → cached open → reconnect) | **NOT TESTED** | needs interactive browser session |
| Offline queue replay to Gmail | **NOT TESTED** | needs a connected Gmail test account |
| Live Gmail read/send/draft | **NOT TESTED** | no test account in this environment |
| Local API security negatives (401/403/413/429) | **NOT TESTED** | Rust server is not executable here |
| Performance profiling / FPS | **NOT TESTED** | no device or browser profiling run |

Nothing above is reported as passing without the command listed next to it.

---

## K. Changed files

### New

```text
android/README.md
android/rust-core/Cargo.toml
android/rust-core/migrations/001_init.sql
android/rust-core/src/{lib,main,contracts,db,keystore,server}.rs
android/app/src/main/AndroidManifest.xml
android/app/src/main/res/xml/network_security_config.xml
android/app/src/main/java/app/mmails/MmailsActivity.kt
android/app/src/main/java/app/mmails/MmailsApplication.kt
android/app/src/main/java/app/mmails/server/MMailsServer.kt
android/app/src/main/java/app/mmails/server/KeystoreVault.kt
client/src/data/{contracts,idb,local-store,platform,mail-repository}.ts
client/src/lib/icons/index.ts
client/src/lib/icons/registry.generated.ts
client/public/icons/registry.json
client/public/icons/brands/**/*.svg            (557 files, 18 directories)
client/tests/icons.test.ts
client/tests/contracts.test.ts
scripts/icons/{catalogue.mjs,build-icon-library.mjs,validate-icon-library.mjs}
docs/engineering/BASELINE_AUDIT.md
docs/engineering/IMPLEMENTATION_REPORT.md
docs/engineering/icon-attribution.md
docs/engineering/icon-inventory.json
docs/engineering/icon-inventory-verified.json
```

### Modified

```text
client/src/lib/api.ts                  platform-aware base URL + local headers
client/src/context/MailContext.tsx     online state, pending count, flush loop
client/src/pages/HomePage.tsx          repository load, offline/pending banners, queued actions
client/src/components/Reader.tsx       repository load, cached notice, queued actions
client/src/pages/ComposePage.tsx       local-first drafts, offline send queue
client/src/components/AppShell.tsx     unified offline/pending banners
client/src/components/Avatar.tsx       bundled brand icons, no remote lookup
client/src/pages/SettingsPage.tsx      local data section, icon/library copy
client/src/index.css                   .avatar-brand tile
client/package.json                    vitest + test script
package.json                           test runs both workspaces, icon scripts
```

### Deleted

```text
client/src/lib/sender-logos.ts         DuckDuckGo icon lookup (replaced by local library)
```

### Dependencies

```text
+ client devDependency: simple-icons 16.41.0 (build-time only, CC0-1.0)
+ client devDependency: vitest 2.1.8
```

No runtime dependency was added to the web bundle. No server dependency changed.

---

## L. Outstanding work

### Code implementation remaining

1. **Android native Google sign-in** and handing short-lived tokens to Rust.
2. **Rust Gmail sync/send/drafts**, replacing the `501` stand-ins.
3. **Rust tests + compilation** on a machine with Rust and the NDK.
4. **Gradle project and wrapper**, APK packaging configuration.
5. **CSP for the web app** (highest remaining web security gap).
6. **Offline UI verification** in a real browser, including the queue replay.
7. **500+ icon catalogue cleanup** — remove the 273 unavailable candidate slugs
   from `catalogue.mjs` so the build log stays quiet.
8. **Full screen redesign** beyond the states added here.

### External Google configuration

- Android OAuth client for `app.mmails` with debug/release fingerprints.
- Consent-screen scopes unchanged; verification still required for restricted
  Gmail scopes.

### Physical device testing

- Server start, port-conflict handling, WebView origin, cookie delivery,
  Keystore unavailability, process death and restart.
- Frame timing and memory on a mid-range device.

### Manual verification

- Offline list → restart → open cached conversation → reconnect → verify queue.
- Backup export/import on the web.
- Icon rendering in both themes.

### Future improvements

- Encrypt the web cache with a passphrase-derived key.
- Add a virtualised search result list (the current list virtualiser is reused
  only on Home).
- Add push notifications (FCM) as planned.

---

## M. Final architecture diagrams

### Android (source only, not built)

```text
MmailsActivity (Kotlin)
   │ starts
   ▼
MMailsServer.kt ──JNI──► rust-core::start()
   │                        ├── Db::open (SQLCipher, Keystore-wrapped key)
   │                        └── Axum on 127.0.0.1:4000
   ▼
WebView ── HTTP + HttpOnly cookie ──► /api/* and bundled frontend
```

### Web

```text
React UI
   │
mail-repository ──► /api (Express, existing) ──► Gmail API
   │                        │
   │                        └── MySQL / PostgreSQL (sessions, tokens, metadata)
   ▼
IndexedDB: threads, details, drafts, outbox
```

### Authentication

```text
Web:     browser ──google──► server callback ──► encrypted tokens (server)
Android: WebView ──native sign-in (planned)──► token handed to Rust (memory only)
```

### Local storage

```text
Web:     IndexedDB (unencrypted, account-scoped, exportable)
Android: SQLCipher file + outbox table + settings table
```

### Gmail synchronisation

```text
Gmail ──History API──► server sync ──► metadata rows ──► client cache
client queue ──reconnect──► repository replay ──► Gmail modify endpoints
```

---

## N. APK readiness

**Not ready.** The APK was intentionally not built.

| Item | Status |
|---|---|
| Rust crate source | Complete for database, guard and read API |
| Rust compilation | BLOCKED — no toolchain |
| Native libraries per ABI | BLOCKED — no NDK / `cargo-ndk` output |
| Kotlin bootstrap | Source complete |
| Gradle project | Missing |
| WebView configuration | Source complete; untested |
| Port 4000 + loopback | Implemented in source; untested |
| Local API token | Implemented (cookie); untested |
| Google Android OAuth | Missing |
| Gmail in Rust | Stub `501` |
| Database initialisation | Implemented; untested |
| Permissions | `INTERNET` only |
| Cleartext policy | Loopback only |

### Recommended next steps

1. Install Rust, the Android NDK and `cargo-ndk`; run `cargo test` and
   `cargo ndk … build --release`.
2. Add a Gradle project for `app.mmails` and verify the JNI symbol names.
3. Add native Google sign-in and the Rust token hand-off, then implement Gmail
   sync/send.
4. Run the device checklist in `android/README.md`.
5. Add a CSP to the web app and verify the offline flow in a browser.
