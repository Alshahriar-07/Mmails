//! Encrypted local database.
//!
//! SQLCipher is enabled at build time (`bundled-sqlcipher-vendored-openssl`), so
//! the file on disk is encrypted. The key is generated once by the Kotlin layer,
//! wrapped by an Android Keystore key and passed to `Db::open` as 64 hex
//! characters. The key is never written to preferences, logs or crash reports.
//!
//! Writes use a single writer connection guarded by a mutex. Every mutation runs
//! inside a transaction, so an interrupted write cannot leave a half-updated row.
//! A failed migration rolls back and the previous schema stays usable.

use std::path::Path;
use std::sync::Mutex;
use std::time::Duration;

use rusqlite::{params, Connection, OptionalExtension, Transaction};
use thiserror::Error;

use crate::contracts::{
    Account, MessageRecord, Participant, StorageStatus, ThreadRecord, CONTRACT_VERSION,
};

#[derive(Debug, Error)]
pub enum DbError {
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("the database key must be 64 hex characters")]
    BadKey,
    #[error("database integrity check failed")]
    Corrupt,
    #[error("database lock is poisoned")]
    Poisoned,
}

pub type DbResult<T> = Result<T, DbError>;

pub struct Db {
    connection: Mutex<Connection>,
}

const MIGRATIONS: &[(i64, &str)] = &[(1, include_str!("../migrations/001_init.sql"))];

const CURRENT_VERSION: i64 = 1;

impl Db {
    /// Opens (or creates) the encrypted database and applies migrations.
    pub fn open(path: &Path, key_hex: &str) -> DbResult<Self> {
        let key = validate_key(key_hex)?;
        let connection = Connection::open(path)?;
        connection.busy_timeout(Duration::from_secs(5))?;
        connection.pragma_update(None, "journal_mode", "WAL")?;
        connection.pragma_update(None, "foreign_keys", "ON")?;
        // Key must be set before any statement touches the file.
        connection.pragma_update(None, "key", format!("x'{key}'"))?;

        // Touch the schema so a wrong key fails here, not on the first query.
        connection
            .query_row("SELECT count(*) FROM sqlite_master", [], |row| row.get::<_, i64>(0))
            .map_err(|_| DbError::BadKey)?;

        let db = Self {
            connection: Mutex::new(connection),
        };
        db.migrate()?;
        Ok(db)
    }

    fn connection(&self) -> DbResult<std::sync::MutexGuard<'_, Connection>> {
        self.connection.lock().map_err(|_| DbError::Poisoned)
    }

    fn migrate(&self) -> DbResult<()> {
        let mut connection = self.connection()?;
        connection.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
               version INTEGER PRIMARY KEY,
               applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
             );",
        )?;

        let applied: i64 = connection
            .query_row(
                "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
                [],
                |row| row.get(0),
            )
            .unwrap_or(0);

        for (version, sql) in MIGRATIONS {
            if *version <= applied {
                continue;
            }
            let transaction = connection.transaction()?;
            transaction.execute_batch(sql)?;
            transaction.execute(
                "INSERT INTO schema_migrations (version) VALUES (?1)",
                params![version],
            )?;
            transaction.commit()?;
        }

        let integrity: String = connection
            .query_row("PRAGMA quick_check", [], |row| row.get(0))
            .unwrap_or_else(|_| "failed".to_string());
        if integrity != "ok" {
            return Err(DbError::Corrupt);
        }
        Ok(())
    }

    pub fn integrity_ok(&self) -> bool {
        let Ok(connection) = self.connection() else {
            return false;
        };
        connection
            .query_row("PRAGMA quick_check", [], |row| row.get::<_, String>(0))
            .map(|value| value == "ok")
            .unwrap_or(false)
    }

    pub fn list_threads(
        &self,
        category: Option<&str>,
        starred: bool,
        archived: bool,
        page: i64,
        page_size: i64,
    ) -> DbResult<(Vec<ThreadRecord>, i64)> {
        let connection = self.connection()?;
        let offset = (page.max(1) - 1) * page_size;
        let mut items = Vec::new();

        let mut statement = connection.prepare(
            "SELECT id, gmail_thread_id, subject, snippet, participant_name, participant_email,
                    last_message_at, message_count, unread_count, has_attachments, category,
                    category_source, category_reason, update_kind, is_archived, is_trashed,
                    is_starred, saved
             FROM threads
             WHERE is_trashed = 0
               AND (?1 IS NULL OR category = ?1)
               AND (?2 = 0 OR is_starred = 1)
               AND (?3 = 1 OR is_archived = 0)
             ORDER BY last_message_at DESC
             LIMIT ?4 OFFSET ?5",
        )?;

        let rows = statement.query_map(
            params![category, starred as i64, archived as i64, page_size, offset],
            |row| {
                Ok(ThreadRecord {
                    id: row.get(0)?,
                    gmail_thread_id: row.get(1)?,
                    subject: row.get(2)?,
                    snippet: row.get(3)?,
                    participant: Participant {
                        name: row.get(4)?,
                        email: row.get(5)?,
                    },
                    participants: Vec::new(),
                    last_message_at: row.get(6)?,
                    message_count: row.get(7)?,
                    unread_count: row.get(8)?,
                    has_attachments: row.get::<_, i64>(9)? != 0,
                    category: row.get(10)?,
                    category_source: row.get(11)?,
                    category_reason: row.get(12)?,
                    update_kind: row.get(13)?,
                    is_archived: row.get::<_, i64>(14)? != 0,
                    is_trashed: row.get::<_, i64>(15)? != 0,
                    is_starred: row.get::<_, i64>(16)? != 0,
                    saved: row.get::<_, i64>(17)? != 0,
                })
            },
        )?;
        for row in rows {
            items.push(row?);
        }

        let total: i64 = connection.query_row(
            "SELECT count(*) FROM threads
             WHERE is_trashed = 0
               AND (?1 IS NULL OR category = ?1)
               AND (?2 = 0 OR is_starred = 1)
               AND (?3 = 1 OR is_archived = 0)",
            params![category, starred as i64, archived as i64],
            |row| row.get(0),
        )?;

        Ok((items, total))
    }

    pub fn get_thread(&self, thread_id: &str) -> DbResult<Option<ThreadRecord>> {
        let connection = self.connection()?;
        connection
            .query_row(
                "SELECT id, gmail_thread_id, subject, snippet, participant_name, participant_email,
                        last_message_at, message_count, unread_count, has_attachments, category,
                        category_source, category_reason, update_kind, is_archived, is_trashed,
                        is_starred, saved
                 FROM threads WHERE id = ?1",
                params![thread_id],
                |row| {
                    Ok(ThreadRecord {
                        id: row.get(0)?,
                        gmail_thread_id: row.get(1)?,
                        subject: row.get(2)?,
                        snippet: row.get(3)?,
                        participant: Participant {
                            name: row.get(4)?,
                            email: row.get(5)?,
                        },
                        participants: Vec::new(),
                        last_message_at: row.get(6)?,
                        message_count: row.get(7)?,
                        unread_count: row.get(8)?,
                        has_attachments: row.get::<_, i64>(9)? != 0,
                        category: row.get(10)?,
                        category_source: row.get(11)?,
                        category_reason: row.get(12)?,
                        update_kind: row.get(13)?,
                        is_archived: row.get::<_, i64>(14)? != 0,
                        is_trashed: row.get::<_, i64>(15)? != 0,
                        is_starred: row.get::<_, i64>(16)? != 0,
                        saved: row.get::<_, i64>(17)? != 0,
                    })
                },
            )
            .optional()
            .map_err(DbError::from)
    }

    pub fn messages_for(&self, thread_id: &str) -> DbResult<Vec<MessageRecord>> {
        let connection = self.connection()?;
        let mut statement = connection.prepare(
            "SELECT gmail_message_id, from_name, from_email, to_json, cc_json, subject, date,
                    is_unread, is_starred, html, text, attachments_json, has_blocked_images,
                    body_error, message_id_header, references_json
             FROM messages WHERE thread_id = ?1 ORDER BY date ASC",
        )?;
        let mut messages = Vec::new();
        let rows = statement.query_map(params![thread_id], |row| {
            let to_json: String = row.get(3)?;
            let cc_json: String = row.get(4)?;
            let attachments_json: String = row.get(11)?;
            let references_json: String = row.get(15)?;
            Ok(MessageRecord {
                id: row.get::<_, String>(0)?,
                gmail_message_id: row.get(0)?,
                from_name: row.get(1)?,
                from_email: row.get(2)?,
                to: serde_json::from_str(&to_json).unwrap_or_default(),
                cc: serde_json::from_str(&cc_json).unwrap_or_default(),
                subject: row.get(5)?,
                date: row.get(6)?,
                is_unread: row.get::<_, i64>(7)? != 0,
                is_starred: row.get::<_, i64>(8)? != 0,
                html: row.get(9)?,
                text: row.get(10)?,
                attachments: serde_json::from_str(&attachments_json).unwrap_or_default(),
                has_blocked_images: row.get::<_, i64>(12)? != 0,
                body_error: row.get::<_, i64>(13)? != 0,
                message_id_header: row.get(14)?,
                references: serde_json::from_str(&references_json).unwrap_or_default(),
            })
        })?;
        for row in rows {
            messages.push(row?);
        }
        Ok(messages)
    }

    pub fn set_thread_flag(&self, thread_id: &str, column: &str, value: bool) -> DbResult<()> {
        let allowed = ["is_archived", "is_trashed", "is_starred"];
        if !allowed.contains(&column) {
            return Err(DbError::Sqlite(rusqlite::Error::InvalidQuery));
        }
        let mut connection = self.connection()?;
        let transaction = connection.transaction()?;
        transaction.execute(
            &format!("UPDATE threads SET {column} = ?1 WHERE id = ?2"),
            params![value as i64, thread_id],
        )?;
        commit_with_outbox(&transaction, thread_id, column, value)?;
        transaction.commit()?;
        Ok(())
    }

    pub fn mark_thread_read(&self, thread_id: &str, unread: bool) -> DbResult<()> {
        let mut connection = self.connection()?;
        let transaction = connection.transaction()?;
        transaction.execute(
            "UPDATE threads SET unread_count = ?1 WHERE id = ?2",
            params![if unread { 1 } else { 0 }, thread_id],
        )?;
        transaction.execute(
            "UPDATE messages SET is_unread = ?1 WHERE thread_id = ?2",
            params![unread as i64, thread_id],
        )?;
        commit_with_outbox(&transaction, thread_id, "is_unread", unread)?;
        transaction.commit()?;
        Ok(())
    }

    pub fn list_accounts(&self) -> DbResult<Vec<Account>> {
        let connection = self.connection()?;
        let mut statement = connection.prepare(
            "SELECT id, email, display_name, avatar_url, status, sync_enabled
             FROM accounts ORDER BY created_at ASC",
        )?;
        let mut accounts = Vec::new();
        let rows = statement.query_map([], |row| {
            Ok(Account {
                id: row.get(0)?,
                email: row.get(1)?,
                display_name: row.get(2)?,
                avatar_url: row.get(3)?,
                status: row.get(4)?,
                sync_enabled: row.get::<_, i64>(5)? != 0,
            })
        })?;
        for row in rows {
            accounts.push(row?);
        }
        Ok(accounts)
    }

    pub fn upsert_account(&self, account: &Account) -> DbResult<()> {
        let connection = self.connection()?;
        connection.execute(
            "INSERT INTO accounts (id, email, display_name, avatar_url, status, sync_enabled)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(id) DO UPDATE SET
               email = excluded.email,
               display_name = excluded.display_name,
               avatar_url = excluded.avatar_url,
               status = excluded.status,
               sync_enabled = excluded.sync_enabled",
            params![
                account.id,
                account.email,
                account.display_name,
                account.avatar_url,
                account.status,
                account.sync_enabled as i64
            ],
        )?;
        Ok(())
    }

    pub fn delete_account(&self, id: &str) -> DbResult<bool> {
        let connection = self.connection()?;
        let removed = connection.execute("DELETE FROM accounts WHERE id = ?1", params![id])?;
        Ok(removed > 0)
    }

    pub fn get_setting(&self, key: &str) -> DbResult<Option<String>> {
        let connection = self.connection()?;
        connection
            .query_row("SELECT value FROM settings WHERE key = ?1", params![key], |row| {
                row.get::<_, String>(0)
            })
            .optional()
            .map_err(DbError::from)
    }

    pub fn set_setting(&self, key: &str, value: &str) -> DbResult<()> {
        let connection = self.connection()?;
        connection.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value,
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn storage_status(&self, database_path: &Path) -> DbResult<StorageStatus> {
        let connection = self.connection()?;
        let count = |table: &str| -> i64 {
            connection
                .query_row(&format!("SELECT count(*) FROM {table}"), [], |row| row.get(0))
                .unwrap_or(0)
        };
        let database_bytes = std::fs::metadata(database_path).map(|meta| meta.len()).unwrap_or(0);
        Ok(StorageStatus {
            database_bytes,
            threads: count("threads"),
            messages: count("messages"),
            drafts: count("drafts"),
            queued_actions: count("outbox"),
            encrypted: true,
            contract_version: CONTRACT_VERSION,
        })
    }
}

/// Record a locally applied change so a reconnect can replay it to Gmail.
fn commit_with_outbox(
    transaction: &Transaction<'_>,
    thread_id: &str,
    column: &str,
    value: bool,
) -> DbResult<()> {
    let operation = match column {
        "is_unread" => "read",
        "is_starred" => "star",
        "is_archived" => "archive",
        "is_trashed" => "trash",
        _ => return Ok(()),
    };
    transaction.execute(
        "INSERT INTO outbox (id, operation, thread_id, value)
         VALUES (?1, ?2, ?3, ?4)",
        params![
            uuid::Uuid::new_v4().to_string(),
            operation,
            thread_id,
            value as i64
        ],
    )?;
    Ok(())
}

fn validate_key(key_hex: &str) -> DbResult<String> {
    let trimmed = key_hex.trim();
    if trimmed.len() != 64 || !trimmed.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err(DbError::BadKey);
    }
    Ok(trimmed.to_lowercase())
}

#[allow(dead_code)]
pub const SCHEMA_VERSION: i64 = CURRENT_VERSION;
