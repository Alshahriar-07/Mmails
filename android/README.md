# MMails Android shell

**Status: source-level implementation. Not compiled or run in this task.**

No Rust toolchain, Android SDK or NDK is installed on the machine used for this
transformation, so nothing here was built, linked or tested on a device. The
final engineering report records this as BLOCKED with the exact commands needed
to verify it.

## What this directory contains

```text
android/
├── rust-core/                     Rust library: database + loopback HTTP server
│   ├── Cargo.toml
│   └── src/
│       ├── lib.rs                 crate root, JNI surface
│       ├── main.rs                desktop-only diagnostics binary
│       ├── contracts.rs           serde contracts (mirror of client/src/data/contracts.ts)
│       ├── db.rs                  SQLite schema, migrations, queries
│       ├── keystore.rs            Android Keystore bridge (compile-gated)
│       └── server.rs              Axum router, auth, limits, static assets
└── app/src/main/
    ├── AndroidManifest.xml
    └── java/app/mmails/MMailsApplication.kt
```

## Architecture

```text
WebView  ──HTTP──►  http://127.0.0.1:4000  ──►  Axum router
                                                   │
                                     Mutex<rusqlite::Connection>
                                                   │
                                        SQLCipher database file
                                                   │
                                        key from Android Keystore
```

- The server binds **127.0.0.1 only** on port **4000**. It never binds a LAN or
  public interface.
- The WebView loads `http://127.0.0.1:4000/`, so the bundled frontend and the
  API share one origin. That removes CORS and keeps the CSP simple.
- A 32-byte random token is generated per launch in Kotlin, stored only in
  memory and Android Keystore-protected storage, and injected into the WebView
  as `window.MMailsNative.getApiToken()`. Every `/api` request must send it as
  `X-MMails-Local-Token`.
- The database key is 32 random bytes generated once, wrapped by an Android
  Keystore AES key (`setUserAuthenticationRequired(false)`,
  `setRandomizedEncryptionRequired(true)`), and opened with
  `PRAGMA key = "x'<hex>'"` before any other statement.
- Gmail operations need the network and a Google access token. The native auth
  layer supplies short-lived tokens through `POST /api/auth/gmail-token`; the
  Rust side keeps them in memory only.

## Build (not run in this task)

Prerequisites: Rust stable, Android SDK, NDK r26+, `cargo-ndk`, `rustup target
add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android`.

```bash
# Rust library for each ABI
cd android/rust-core
cargo ndk -t arm64-v8a -t armeabi-v7a -t x86_64 -o ../app/src/main/jniLibs build --release

# Android shell (APK is intentionally NOT built in this task)
cd android
./gradlew assembleDebug   # when a Gradle wrapper is added
```

`Cargo.toml` uses `rusqlite` with `bundled-sqlcipher-vendored-openssl` so the
database is encrypted with SQLCipher and does not depend on a system OpenSSL.
This requires a C compiler for each Android ABI, which `cargo-ndk` provides.

## Known blockers

1. No Gradle project, wrapper or `build.gradle` exists in the repository yet.
   The Kotlin bootstrap and manifest are provided as source; the Gradle files
   must be generated for the chosen Android Gradle Plugin version.
2. No Google OAuth Android client exists for the package
   `app.mmails`. A debug and release SHA-1/SHA-256 fingerprint must be
   registered in Google Cloud Console before native sign-in can work.
3. `cargo` and the NDK are absent on the build machine, so nothing in this
   directory has been compiled.
