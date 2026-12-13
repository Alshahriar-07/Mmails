//! MMails Android core library.
//!
//! The Kotlin shell calls `start` through JNI. It binds the loopback server,
//! opens the encrypted database and returns only after a TCP connect to
//! 127.0.0.1:4000 succeeds, so a port conflict is reported to the UI instead of
//! being reported as success.

pub mod contracts;
pub mod db;
pub mod keystore;
pub mod server;

use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use tokio::sync::oneshot;

pub use server::{ServerConfig, BIND_ADDRESS, PRODUCTION_PORT};

struct RunningServer {
    shutdown: oneshot::Sender<()>,
    thread: std::thread::JoinHandle<()>,
    port: u16,
}

fn slot() -> &'static Mutex<Option<RunningServer>> {
    static SLOT: OnceLock<Mutex<Option<RunningServer>>> = OnceLock::new();
    SLOT.get_or_init(|| Mutex::new(None))
}

/// Starts the local backend. Returns the bound port on success.
pub fn start(config: ServerConfig) -> Result<u16, String> {
    let mut guard = slot().lock().map_err(|_| "server state is poisoned".to_string())?;
    if let Some(running) = guard.as_ref() {
        return Ok(running.port);
    }

    let port = config.port;
    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();

    let thread = std::thread::Builder::new()
        .name("mmails-local-server".to_string())
        .spawn(move || {
            let runtime = match tokio::runtime::Builder::new_multi_thread()
                .worker_threads(2)
                .enable_all()
                .build()
            {
                Ok(runtime) => runtime,
                Err(error) => {
                    log::error!("could not build the local runtime: {error}");
                    return;
                }
            };
            if let Err(error) = runtime.block_on(server::run(config, shutdown_rx)) {
                log::error!("local server stopped: {error}");
            }
        })
        .map_err(|error| format!("could not start the server thread: {error}"))?;

    // Readiness probe: the port must accept loopback connections before the
    // WebView is allowed to load.
    let address: SocketAddr = format!("{BIND_ADDRESS}:{port}")
        .parse()
        .map_err(|error| format!("bad address: {error}"))?;
    let deadline = Instant::now() + Duration::from_secs(5);
    let mut ready = false;
    while Instant::now() < deadline {
        if TcpStream::connect_timeout(&address, Duration::from_millis(250)).is_ok() {
            ready = true;
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }

    if !ready {
        let _ = shutdown_tx.send(());
        return Err(format!(
            "the local server did not start on {address}. Port {port} may already be in use."
        ));
    }

    *guard = Some(RunningServer {
        shutdown: shutdown_tx,
        thread,
        port,
    });
    Ok(port)
}

/// Stops the server and waits briefly for the thread to finish.
pub fn stop() {
    let Ok(mut guard) = slot().lock() else {
        return;
    };
    if let Some(running) = guard.take() {
        let _ = running.shutdown.send(());
        let _ = running.thread.join();
    }
}

pub fn is_running() -> bool {
    slot()
        .lock()
        .map(|guard| guard.is_some())
        .unwrap_or(false)
}

pub fn default_paths(files_dir: &str) -> (PathBuf, PathBuf) {
    let root = PathBuf::from(files_dir);
    (root.join("mmails.db"), root.join("web"))
}

#[cfg(target_os = "android")]
mod android_bridge {
    use super::*;
    use jni::objects::{JClass, JString};
    use jni::sys::{jboolean, jint, jstring};
    use jni::JNIEnv;

    fn read(env: &mut JNIEnv<'_>, value: &JString<'_>) -> Result<String, String> {
        env.get_string(value)
            .map(|text| text.into())
            .map_err(|error| error.to_string())
    }

    fn respond(env: &mut JNIEnv<'_>, payload: String) -> jstring {
        env.new_string(payload)
            .map(|value| value.into_raw())
            .unwrap_or(std::ptr::null_mut())
    }

    #[no_mangle]
    pub extern "system" fn Java_app_mmails_server_MMailsServer_nativeStart(
        mut env: JNIEnv<'_>,
        _class: JClass<'_>,
        files_dir: JString<'_>,
        db_key_hex: JString<'_>,
        token: JString<'_>,
        port: jint,
    ) -> jstring {
        let result = (|| -> Result<u16, String> {
            let files = read(&mut env, &files_dir)?;
            let key = read(&mut env, &db_key_hex)?;
            let token = read(&mut env, &token)?;
            if key.len() != 64 {
                return Err("the database key must be 64 hex characters".to_string());
            }
            if token.len() < 32 {
                return Err("the local session token is too short".to_string());
            }
            let (db_path, static_dir) = default_paths(&files);
            let port = u16::try_from(port).unwrap_or(PRODUCTION_PORT);
            start(ServerConfig {
                db_path,
                db_key_hex: key,
                token,
                static_dir,
                port,
            })
        })();

        let payload = match result {
            Ok(port) => serde_json::json!({ "ok": true, "port": port }).to_string(),
            Err(message) => serde_json::json!({ "ok": false, "error": message }).to_string(),
        };
        respond(&mut env, payload)
    }

    #[no_mangle]
    pub extern "system" fn Java_app_mmails_server_MMailsServer_nativeStop(
        _env: JNIEnv<'_>,
        _class: JClass<'_>,
    ) {
        stop();
    }

    #[no_mangle]
    pub extern "system" fn Java_app_mmails_server_MMailsServer_nativeIsRunning(
        _env: JNIEnv<'_>,
        _class: JClass<'_>,
    ) -> jboolean {
        is_running() as jboolean
    }
}
