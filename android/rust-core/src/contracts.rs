//! Wire contracts for the Android local API.
//!
//! These mirror `client/src/data/contracts.ts`. `CONTRACT_VERSION` must be
//! bumped together with the TypeScript constant; the client refuses to read a
//! local database written by a different contract version.

use serde::{Deserialize, Serialize};

pub const CONTRACT_VERSION: u32 = 1;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Participant {
    pub name: Option<String>,
    pub email: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadRecord {
    pub id: String,
    pub gmail_thread_id: String,
    pub subject: Option<String>,
    pub snippet: Option<String>,
    pub participant: Participant,
    pub participants: Vec<Participant>,
    pub last_message_at: String,
    pub message_count: i64,
    pub unread_count: i64,
    pub has_attachments: bool,
    pub category: String,
    pub category_source: String,
    pub category_reason: Option<String>,
    pub update_kind: Option<String>,
    pub is_archived: bool,
    pub is_trashed: bool,
    pub is_starred: bool,
    pub saved: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentRecord {
    pub attachment_id: String,
    pub filename: String,
    pub mime_type: String,
    pub size: i64,
    pub inline: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MessageRecord {
    pub id: String,
    pub gmail_message_id: String,
    pub from_name: Option<String>,
    pub from_email: Option<String>,
    pub to: Vec<String>,
    pub cc: Vec<String>,
    pub subject: Option<String>,
    pub date: String,
    pub is_unread: bool,
    pub is_starred: bool,
    pub html: Option<String>,
    pub text: Option<String>,
    pub attachments: Vec<AttachmentRecord>,
    pub has_blocked_images: bool,
    pub body_error: bool,
    pub message_id_header: Option<String>,
    pub references: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadDetail {
    pub thread: ThreadRecord,
    pub messages: Vec<MessageRecord>,
    pub truncated: bool,
    pub images_allowed: bool,
    pub remote_image_policy: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    pub email: String,
    pub display_name: Option<String>,
    pub avatar_url: Option<String>,
    pub status: String,
    pub sync_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComposePayload {
    pub to: Vec<String>,
    pub cc: Vec<String>,
    pub bcc: Vec<String>,
    pub subject: String,
    pub body: String,
    #[serde(default)]
    pub attachments: Vec<ComposeAttachment>,
    pub thread_id: Option<String>,
    pub in_reply_to: Option<String>,
    pub references: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComposeAttachment {
    pub filename: String,
    pub mime_type: String,
    pub data: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiError {
    pub code: String,
    pub message: String,
    #[serde(default)]
    pub retryable: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Health {
    pub status: &'static str,
    pub database: &'static str,
    pub port: u16,
    pub contract_version: u32,
    pub encrypted: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadPage {
    pub items: Vec<ThreadRecord>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
    pub has_more: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageStatus {
    pub database_bytes: u64,
    pub threads: i64,
    pub messages: i64,
    pub drafts: i64,
    pub queued_actions: i64,
    pub encrypted: bool,
    pub contract_version: u32,
}

/// Structured error response: `{ "error": { ... } }`.
pub fn error_body(code: &str, message: &str, retryable: bool) -> serde_json::Value {
    serde_json::json!({
        "error": {
            "code": code,
            "message": message,
            "details": null,
            "retryable": retryable,
        }
    })
}
