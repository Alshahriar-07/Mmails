//! Desktop diagnostics binary.
//!
//! This is **not** the Android entry point. It exists so the SQLite schema, API
//! routing and security middleware can be exercised on a workstation. It binds
//! loopback on a diagnostic port (4010 by default) and never changes the
//! production port requirement of 4000 for the Android shell.

use std::env;
use std::path::PathBuf;

use mmails_core::keystore::{generate_key_hex, generate_session_token};
use mmails_core::{start, stop, ServerConfig};

fn main() {
    let files = env::var("MMAILS_FILES_DIR").unwrap_or_else(|_| "./.mmails-dev".to_string());
    let root = PathBuf::from(files);
    let assets = env::var("MMAILS_ASSETS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|_| root.join("web"));
    let port: u16 = env::var("MMAILS_DIAGNOSTIC_PORT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(4010);

    if let Err(error) = std::fs::create_dir_all(&root) {
        eprintln!("could not create {root:?}: {error}");
        std::process::exit(1);
    }

    let token = env::var("MMAILS_LOCAL_TOKEN").unwrap_or_else(|_| generate_session_token());
    println!("diagnostic token: {token}");
    println!("loopback only: http://127.0.0.1:{port}");

    let result = start(ServerConfig {
        db_path: root.join("mmails.db"),
        db_key_hex: env::var("MMAILS_DB_KEY").unwrap_or_else(|_| generate_key_hex()),
        token,
        static_dir: assets,
        port,
    });

    match result {
        Ok(bound) => println!("listening on 127.0.0.1:{bound}"),
        Err(error) => {
            eprintln!("startup failed: {error}");
            std::process::exit(1);
        }
    }

    println!("press Ctrl+C to stop");
    let _ = std::io::Read::read(&mut std::io::stdin(), &mut [0u8; 1]);
    stop();
}
