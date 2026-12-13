//! Loopback-only HTTP server.
//!
//! Security posture:
//!  - binds 127.0.0.1 (never 0.0.0.0, never a LAN address);
//!  - requires the per-launch `X-MMails-Local-Token` header on every /api call;
//!  - rejects unexpected `Host` headers (DNS-rebinding guard);
//!  - rejects a non-loopback `Origin` when one is present;
//!  - caps request bodies at 12 MiB and applies a simple per-second rate limit;
//!  - returns structured errors with stable codes;
//!  - serves the bundled frontend and the API from the same origin.

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::body::Body;
use axum::extract::{Query, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, patch, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::json;
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::services::{ServeDir, ServeFile};

use crate::contracts::{
    error_body, Account, Health, StorageStatus, ThreadDetail, ThreadPage, CONTRACT_VERSION,
};
use crate::db::{Db, DbError};

pub const BIND_ADDRESS: &str = "127.0.0.1";
pub const PRODUCTION_PORT: u16 = 4000;
const MAX_BODY_BYTES: usize = 12 * 1024 * 1024;
const RATE_LIMIT_PER_SECOND: u32 = 120;
const ALLOWED_HOSTS: [&str; 2] = ["127.0.0.1", "localhost"];

pub struct ServerConfig {
    pub db_path: PathBuf,
    pub db_key_hex: String,
    pub token: String,
    pub static_dir: PathBuf,
    pub port: u16,
}

pub struct AppState {
    db: Db,
    token: String,
    db_path: PathBuf,
    limiter: Mutex<RateWindow>,
}

struct RateWindow {
    started: Instant,
    count: u32,
}

impl RateWindow {
    fn new() -> Self {
        Self {
            started: Instant::now(),
            count: 0,
        }
    }
}

fn api_error(status: StatusCode, code: &str, message: &str, retryable: bool) -> Response {
    (status, Json(error_body(code, message, retryable))).into_response()
}

/// Rejects requests that do not carry this launch's token, come from a
/// non-loopback origin, or address an unexpected host.
async fn guard(State(state): State<Arc<AppState>>, request: Request, next: Next) -> Response {
    let headers = request.headers();

    if let Some(host) = headers.get(header::HOST).and_then(|value| value.to_str().ok()) {
        let hostname = host.split(':').next().unwrap_or(host);
        if !ALLOWED_HOSTS.contains(&hostname) {
            return api_error(StatusCode::FORBIDDEN, "bad_host", "This server only answers loopback requests.", false);
        }
    }

    if let Some(origin) = headers.get(header::ORIGIN).and_then(|value| value.to_str().ok()) {
        let allowed = origin.starts_with("http://127.0.0.1")
            || origin.starts_with("http://localhost")
            || origin == "null";
        if !allowed {
            return api_error(StatusCode::FORBIDDEN, "bad_origin", "Cross-origin access is not allowed.", false);
        }
    }

    // The Android WebView carries the token in an HttpOnly cookie, so page
    // scripts cannot read it. A native caller may send the header instead.
    let header_token = headers
        .get("x-mmails-local-token")
        .and_then(|value| value.to_str().ok())
        .map(str::to_string);
    let cookie_token = headers
        .get(header::COOKIE)
        .and_then(|value| value.to_str().ok())
        .and_then(|cookies| {
            cookies.split(';').find_map(|pair| {
                let mut parts = pair.trim().splitn(2, '=');
                match (parts.next(), parts.next()) {
                    (Some("mmails_local"), Some(value)) => Some(value.to_string()),
                    _ => None,
                }
            })
        });
    let token_ok = header_token
        .or(cookie_token)
        .map(|value| constant_time_eq(value.as_bytes(), state.token.as_bytes()))
        .unwrap_or(false);
    if !token_ok {
        return api_error(StatusCode::UNAUTHORIZED, "unauthorized", "Missing or invalid local session token.", false);
    }

    if let Ok(mut window) = state.limiter.lock() {
        if window.started.elapsed() >= Duration::from_secs(1) {
            *window = RateWindow::new();
        }
        window.count += 1;
        if window.count > RATE_LIMIT_PER_SECOND {
            return api_error(StatusCode::TOO_MANY_REQUESTS, "rate_limited", "Too many local requests.", true);
        }
    }

    next.run(request).await
}

fn constant_time_eq(left: &[u8], right: &[u8]) -> bool {
    if left.len() != right.len() {
        return false;
    }
    let mut diff = 0u8;
    for (a, b) in left.iter().zip(right.iter()) {
        diff |= a ^ b;
    }
    diff == 0
}

async fn health(State(state): State<Arc<AppState>>) -> Response {
    let healthy = state.db.integrity_ok();
    let body = Health {
        status: if healthy { "ok" } else { "degraded" },
        database: if healthy { "ok" } else { "error" },
        port: PRODUCTION_PORT,
        contract_version: CONTRACT_VERSION,
        encrypted: true,
    };
    (if healthy { StatusCode::OK } else { StatusCode::SERVICE_UNAVAILABLE }, Json(body)).into_response()
}

#[derive(Debug, Deserialize)]
struct ListQuery {
    category: Option<String>,
    #[serde(default)]
    starred: bool,
    #[serde(default)]
    archived: bool,
    #[serde(default = "default_page")]
    page: i64,
    #[serde(default = "default_page_size")]
    page_size: i64,
}

fn default_page() -> i64 {
    1
}
fn default_page_size() -> i64 {
    25
}

async fn list_threads(State(state): State<Arc<AppState>>, Query(query): Query<ListQuery>) -> Response {
    let page_size = query.page_size.clamp(1, 100);
    match state.db.list_threads(
        query.category.as_deref(),
        query.starred,
        query.archived,
        query.page,
        page_size,
    ) {
        Ok((items, total)) => {
            let has_more = query.page * page_size < total;
            Json(ThreadPage {
                items,
                total,
                page: query.page,
                page_size,
                has_more,
            })
            .into_response()
        }
        Err(error) => db_failure(error),
    }
}

async fn get_thread_detail(State(state): State<Arc<AppState>>, axum::extract::Path(id): axum::extract::Path<String>) -> Response {
    match state.db.get_thread(&id) {
        Ok(Some(thread)) => match state.db.messages_for(&id) {
            Ok(messages) => Json(ThreadDetail {
                thread,
                messages,
                truncated: false,
                images_allowed: false,
                remote_image_policy: "block".to_string(),
            })
            .into_response(),
            Err(error) => db_failure(error),
        },
        Ok(None) => api_error(StatusCode::NOT_FOUND, "not_found", "That conversation is not cached on this device.", false),
        Err(error) => db_failure(error),
    }
}

#[derive(Debug, Deserialize)]
struct ReadPatch {
    unread: bool,
}

#[derive(Debug, Deserialize)]
struct StarPatch {
    starred: bool,
}

async fn patch_read(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<String>,
    Json(body): Json<ReadPatch>,
) -> Response {
    match state.db.mark_thread_read(&id, body.unread) {
        Ok(()) => Json(json!({ "ok": true, "queued": true })).into_response(),
        Err(error) => db_failure(error),
    }
}

async fn patch_star(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<String>,
    Json(body): Json<StarPatch>,
) -> Response {
    match state.db.set_thread_flag(&id, "is_starred", body.starred) {
        Ok(()) => Json(json!({ "ok": true, "queued": true })).into_response(),
        Err(error) => db_failure(error),
    }
}

async fn list_accounts(State(state): State<Arc<AppState>>) -> Response {
    match state.db.list_accounts() {
        Ok(accounts) => Json(json!({ "accounts": accounts })).into_response(),
        Err(error) => db_failure(error),
    }
}

async fn create_account(State(state): State<Arc<AppState>>, Json(account): Json<Account>) -> Response {
    match state.db.upsert_account(&account) {
        Ok(()) => (StatusCode::CREATED, Json(json!({ "account": account }))).into_response(),
        Err(error) => db_failure(error),
    }
}

async fn remove_account(
    State(state): State<Arc<AppState>>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> Response {
    match state.db.delete_account(&id) {
        Ok(true) => StatusCode::NO_CONTENT.into_response(),
        Ok(false) => api_error(StatusCode::NOT_FOUND, "not_found", "No such account.", false),
        Err(error) => db_failure(error),
    }
}

#[derive(Debug, Deserialize)]
struct SearchQuery {
    q: String,
}

async fn search(State(state): State<Arc<AppState>>, Query(query): Query<SearchQuery>) -> Response {
    let term = format!("%{}%", query.q.trim().to_lowercase());
    match state
        .db
        .list_threads(None, false, true, 1, 50)
        .map(|(items, _)| {
            items
                .into_iter()
                .filter(|thread| {
                    let haystack = format!(
                        "{} {} {}",
                        thread.subject.clone().unwrap_or_default(),
                        thread.snippet.clone().unwrap_or_default(),
                        thread.participant.email.clone().unwrap_or_default()
                    )
                    .to_lowercase();
                    haystack.contains(term.trim_matches('%'))
                })
                .collect::<Vec<_>>()
        }) {
        Ok(items) => Json(json!({ "items": items })).into_response(),
        Err(error) => db_failure(error),
    }
}

async fn settings_get(State(state): State<Arc<AppState>>) -> Response {
    match state.db.get_setting("preferences") {
        Ok(Some(value)) => match serde_json::from_str::<serde_json::Value>(&value) {
            Ok(settings) => Json(json!({ "settings": settings })).into_response(),
            Err(_) => Json(json!({ "settings": {} })).into_response(),
        },
        Ok(None) => Json(json!({ "settings": {} })).into_response(),
        Err(error) => db_failure(error),
    }
}

async fn settings_patch(
    State(state): State<Arc<AppState>>,
    Json(patch): Json<serde_json::Value>,
) -> Response {
    let merged = match state.db.get_setting("preferences") {
        Ok(Some(current)) => {
            let mut base: serde_json::Value =
                serde_json::from_str(&current).unwrap_or_else(|_| json!({}));
            if let (Some(target), Some(source)) = (base.as_object_mut(), patch.as_object()) {
                for (key, value) in source {
                    target.insert(key.clone(), value.clone());
                }
            }
            base
        }
        _ => patch,
    };
    match state.db.set_setting("preferences", &merged.to_string()) {
        Ok(()) => Json(json!({ "settings": merged })).into_response(),
        Err(error) => db_failure(error),
    }
}

async fn storage_status(State(state): State<Arc<AppState>>) -> Response {
    let status: StorageStatus = match state.db.storage_status(&state.db_path) {
        Ok(status) => status,
        Err(error) => return db_failure(error),
    };
    Json(status).into_response()
}

/// Gmail calls need a live Google access token from the native auth layer. Until
/// that token is supplied, these endpoints answer honestly instead of pretending
/// to have sent or synchronised mail.
async fn needs_google_auth() -> Response {
    api_error(
        StatusCode::NOT_IMPLEMENTED,
        "native_auth_required",
        "This action needs a Google access token from the Android sign-in layer.",
        true,
    )
}

fn db_failure(error: DbError) -> Response {
    api_error(StatusCode::INTERNAL_SERVER_ERROR, "storage_error", &error.to_string(), true)
}

fn router(state: Arc<AppState>, static_dir: PathBuf) -> Router {
    let api = Router::new()
        .route("/health", get(health))
        .route("/accounts", get(list_accounts).post(create_account))
        .route("/accounts/:id", delete(remove_account))
        .route("/emails", get(list_threads))
        .route("/emails/:id", get(get_thread_detail))
        .route("/threads/:id", get(get_thread_detail))
        .route("/emails/:id/read", patch(patch_read))
        .route("/emails/:id/star", patch(patch_star))
        .route("/search", get(search))
        .route("/settings", get(settings_get).patch(settings_patch))
        .route("/storage/status", get(storage_status))
        .route("/emails/sync", post(needs_google_auth))
        .route("/emails/send", post(needs_google_auth))
        .route("/emails/drafts", post(needs_google_auth))
        .route("/emails/drafts/:id", patch(needs_google_auth))
        .layer(middleware::from_fn_with_state(state.clone(), guard))
        .layer(RequestBodyLimitLayer::new(MAX_BODY_BYTES));

    let index = static_dir.join("index.html");
    let assets = ServeDir::new(&static_dir).not_found_service(ServeFile::new(index));

    Router::new()
        .nest("/api", api)
        .fallback_service(assets)
        .with_state(state)
}

/// Binds the loopback port and serves until `shutdown` fires. A port conflict is
/// returned as an error so the Kotlin layer can report it; it is never swallowed.
pub async fn run(config: ServerConfig, shutdown: oneshot::Receiver<()>) -> Result<(), String> {
    let db = Db::open(&config.db_path, &config.db_key_hex).map_err(|error| format!("database: {error}"))?;

    let address: SocketAddr = format!("{BIND_ADDRESS}:{}", config.port)
        .parse()
        .map_err(|error| format!("address: {error}"))?;
    let listener = TcpListener::bind(address)
        .await
        .map_err(|error| format!("port {} is unavailable: {error}", config.port))?;

    let state = Arc::new(AppState {
        db,
        token: config.token,
        db_path: config.db_path,
        limiter: Mutex::new(RateWindow::new()),
    });

    axum::serve(listener, router(state, config.static_dir))
        .with_graceful_shutdown(async move {
            let _ = shutdown.await;
        })
        .await
        .map_err(|error| format!("server: {error}"))
}

/// Adds the header the WebView client must echo on every API call.
pub fn security_headers(token: &str) -> HeaderMap {
    let mut headers = HeaderMap::new();
    if let Ok(value) = HeaderValue::from_str(token) {
        headers.insert("x-mmails-local-token", value);
    }
    headers
}

#[allow(dead_code)]
fn assert_body_type(_: Body) {}
