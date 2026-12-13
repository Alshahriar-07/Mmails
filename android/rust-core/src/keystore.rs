//! Database key and local token handling.
//!
//! Kotlin owns the Android Keystore: it generates one AES-256 key inside the
//! Keystore, wraps a random 32-byte database key with it, and stores only the
//! wrapped bytes. Android Keystore keys never leave secure hardware, so the
//! plaintext database key exists only in this process's memory.
//!
//! This module validates the key material and keeps it in a type that is wiped
//! on drop. It is not a replacement for the Keystore.

use rand::RngCore;

/// A 32-byte database key held as lowercase hex.
pub struct DbKey(String);

impl DbKey {
    pub fn parse(raw: &str) -> Result<Self, String> {
        let trimmed = raw.trim();
        if trimmed.len() != 64 || !trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err("the database key must be 64 hex characters".to_string());
        }
        Ok(Self(trimmed.to_lowercase()))
    }

    pub fn as_hex(&self) -> &str {
        &self.0
    }
}

impl Drop for DbKey {
    fn drop(&mut self) {
        // Overwrite the heap buffer before it is released.
        unsafe {
            let bytes = self.0.as_bytes_mut();
            for byte in bytes.iter_mut() {
                *byte = 0;
            }
        }
    }
}

/// 32 random bytes, hex encoded. Used for the database key on first run.
pub fn generate_key_hex() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// 32 random bytes, base64url-free hex. Used for the per-launch API token.
pub fn generate_session_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_short_keys() {
        assert!(DbKey::parse("abcd").is_err());
    }

    #[test]
    fn accepts_hex_keys() {
        let key = generate_key_hex();
        assert_eq!(key.len(), 64);
        assert!(DbKey::parse(&key).is_ok());
    }

    #[test]
    fn token_has_entropy() {
        let first = generate_session_token();
        let second = generate_session_token();
        assert_eq!(first.len(), 64);
        assert_ne!(first, second);
    }
}
