-- Mmails initial schema.
-- Stores account metadata, minimal message metadata, settings, rules and sync cursors.
-- Deliberately does NOT store full message bodies, attachment bytes or OTP codes.

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) NOT NULL,
  google_sub VARCHAR(64) NOT NULL,
  email VARCHAR(320) NOT NULL,
  name VARCHAR(255) NULL,
  picture_url VARCHAR(1024) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_google_sub (google_sub),
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessions (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  token_hash CHAR(64) NOT NULL,
  user_agent VARCHAR(255) NULL,
  ip_hash CHAR(64) NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  last_seen_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_sessions_token_hash (token_hash),
  KEY idx_sessions_user (user_id),
  KEY idx_sessions_expires (expires_at),
  CONSTRAINT fk_sessions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mail_accounts (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  provider ENUM('gmail') NOT NULL DEFAULT 'gmail',
  email VARCHAR(320) NOT NULL,
  google_sub VARCHAR(64) NOT NULL,
  display_name VARCHAR(255) NULL,
  avatar_url VARCHAR(1024) NULL,
  status ENUM('connected', 'needs_reauth', 'disconnected', 'error') NOT NULL DEFAULT 'connected',
  sync_enabled TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_mail_accounts_user_email (user_id, email),
  UNIQUE KEY uq_mail_accounts_google_sub (google_sub),
  KEY idx_mail_accounts_user (user_id),
  CONSTRAINT fk_mail_accounts_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS oauth_credentials (
  account_id CHAR(36) NOT NULL,
  refresh_token_enc TEXT NOT NULL,
  access_token_enc TEXT NULL,
  access_token_expires_at DATETIME(3) NULL,
  scope VARCHAR(1024) NOT NULL DEFAULT '',
  token_type VARCHAR(32) NOT NULL DEFAULT 'Bearer',
  encryption_key_version SMALLINT NOT NULL DEFAULT 1,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (account_id),
  CONSTRAINT fk_oauth_credentials_account FOREIGN KEY (account_id) REFERENCES mail_accounts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash CHAR(64) NOT NULL,
  code_verifier_enc TEXT NOT NULL,
  redirect_to VARCHAR(512) NULL,
  expires_at DATETIME(3) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (state_hash),
  KEY idx_oauth_states_expires (expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mail_threads (
  id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  gmail_thread_id VARCHAR(64) NOT NULL,
  subject VARCHAR(1000) NULL,
  snippet VARCHAR(1000) NULL,
  participants JSON NULL,
  participant_name VARCHAR(255) NULL,
  participant_email VARCHAR(320) NULL,
  last_message_at DATETIME(3) NOT NULL,
  message_count INT NOT NULL DEFAULT 0,
  unread_count INT NOT NULL DEFAULT 0,
  has_attachments TINYINT(1) NOT NULL DEFAULT 0,
  category ENUM('inbox', 'auth', 'channels', 'github', 'others') NOT NULL DEFAULT 'inbox',
  category_source ENUM('default', 'rule', 'manual', 'auth_detection') NOT NULL DEFAULT 'default',
  category_reason VARCHAR(512) NULL,
  matched_rule_id CHAR(36) NULL,
  update_kind ENUM('social', 'promotions', 'newsletters') NULL,
  is_archived TINYINT(1) NOT NULL DEFAULT 0,
  is_trashed TINYINT(1) NOT NULL DEFAULT 0,
  is_starred TINYINT(1) NOT NULL DEFAULT 0,
  labels JSON NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_threads_account_gmail (account_id, gmail_thread_id),
  KEY idx_threads_list (account_id, category, is_archived, last_message_at),
  KEY idx_threads_updates (account_id, update_kind, last_message_at),
  KEY idx_threads_unread (account_id, unread_count),
  CONSTRAINT fk_threads_account FOREIGN KEY (account_id) REFERENCES mail_accounts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mail_messages (
  id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  thread_id CHAR(36) NOT NULL,
  gmail_message_id VARCHAR(64) NOT NULL,
  gmail_thread_id VARCHAR(64) NOT NULL,
  from_name VARCHAR(255) NULL,
  from_email VARCHAR(320) NULL,
  to_emails JSON NULL,
  cc_emails JSON NULL,
  subject VARCHAR(1000) NULL,
  snippet VARCHAR(1000) NULL,
  internal_date DATETIME(3) NOT NULL,
  label_ids JSON NULL,
  is_unread TINYINT(1) NOT NULL DEFAULT 0,
  has_attachments TINYINT(1) NOT NULL DEFAULT 0,
  attachments JSON NULL,
  size_estimate INT NULL,
  category ENUM('inbox', 'auth', 'channels', 'github', 'others') NOT NULL DEFAULT 'inbox',
  category_source ENUM('default', 'rule', 'manual', 'auth_detection') NOT NULL DEFAULT 'default',
  category_reason VARCHAR(512) NULL,
  update_kind ENUM('social', 'promotions', 'newsletters') NULL,
  is_starred TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_messages_account_gmail (account_id, gmail_message_id),
  KEY idx_messages_thread (thread_id, internal_date),
  KEY idx_messages_account_date (account_id, internal_date),
  KEY idx_messages_category (account_id, category, internal_date),
  CONSTRAINT fk_messages_account FOREIGN KEY (account_id) REFERENCES mail_accounts (id) ON DELETE CASCADE,
  CONSTRAINT fk_messages_thread FOREIGN KEY (thread_id) REFERENCES mail_threads (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS category_rules (
  id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  name VARCHAR(120) NOT NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 1,
  position INT NOT NULL DEFAULT 0,
  condition_type ENUM('sender', 'domain', 'subject', 'gmail_label') NOT NULL,
  condition_value VARCHAR(320) NOT NULL,
  target_category ENUM('inbox', 'auth', 'channels', 'github', 'others') NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_rules_account_position (account_id, enabled, position),
  CONSTRAINT fk_rules_account FOREIGN KEY (account_id) REFERENCES mail_accounts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS message_category_overrides (
  id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  thread_id CHAR(36) NOT NULL,
  scope_message_id VARCHAR(64) NOT NULL DEFAULT '',
  category ENUM('inbox', 'auth', 'channels', 'github', 'others') NOT NULL,
  previous_category ENUM('inbox', 'auth', 'channels', 'github', 'others') NULL,
  reason VARCHAR(512) NULL,
  rule_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_override_scope (account_id, thread_id, scope_message_id),
  KEY idx_overrides_rule (rule_id),
  CONSTRAINT fk_overrides_account FOREIGN KEY (account_id) REFERENCES mail_accounts (id) ON DELETE CASCADE,
  CONSTRAINT fk_overrides_thread FOREIGN KEY (thread_id) REFERENCES mail_threads (id) ON DELETE CASCADE,
  CONSTRAINT fk_overrides_rule FOREIGN KEY (rule_id) REFERENCES category_rules (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS user_settings (
  user_id CHAR(36) NOT NULL,
  theme ENUM('light', 'dark', 'system') NOT NULL DEFAULT 'system',
  accent VARCHAR(24) NOT NULL DEFAULT 'blue',
  text_size ENUM('small', 'default', 'large') NOT NULL DEFAULT 'default',
  density ENUM('comfortable', 'compact') NOT NULL DEFAULT 'comfortable',
  page_size SMALLINT NOT NULL DEFAULT 25,
  default_category ENUM('inbox', 'auth', 'channels', 'github', 'others') NOT NULL DEFAULT 'inbox',
  category_order JSON NULL,
  category_visibility JSON NULL,
  sender_grouping TINYINT(1) NOT NULL DEFAULT 1,
  show_unread_counts TINYINT(1) NOT NULL DEFAULT 1,
  otp_popup_enabled TINYINT(1) NOT NULL DEFAULT 1,
  otp_window_minutes TINYINT NOT NULL DEFAULT 5,
  otp_copy_confirmation TINYINT(1) NOT NULL DEFAULT 1,
  otp_suppress_minutes SMALLINT NOT NULL DEFAULT 30,
  remote_images ENUM('block', 'ask', 'allow') NOT NULL DEFAULT 'block',
  notifications_in_app TINYINT(1) NOT NULL DEFAULT 1,
  notifications_browser TINYINT(1) NOT NULL DEFAULT 0,
  notifications_categories JSON NULL,
  analytics_enabled TINYINT(1) NOT NULL DEFAULT 0,
  sync_poll_enabled TINYINT(1) NOT NULL DEFAULT 1,
  reduced_motion TINYINT(1) NOT NULL DEFAULT 0,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (user_id),
  CONSTRAINT fk_settings_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sync_states (
  account_id CHAR(36) NOT NULL,
  history_id VARCHAR(32) NULL,
  initial_sync_completed_at DATETIME(3) NULL,
  last_sync_started_at DATETIME(3) NULL,
  last_sync_completed_at DATETIME(3) NULL,
  last_sync_error VARCHAR(512) NULL,
  sync_status ENUM('idle', 'syncing', 'error', 'needs_reauth') NOT NULL DEFAULT 'idle',
  initial_page_token VARCHAR(512) NULL,
  oldest_message_at DATETIME(3) NULL,
  oldest_page_token VARCHAR(512) NULL,
  older_sync_exhausted TINYINT(1) NOT NULL DEFAULT 0,
  last_polled_at DATETIME(3) NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (account_id),
  CONSTRAINT fk_sync_states_account FOREIGN KEY (account_id) REFERENCES mail_accounts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS saved_items (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  account_id CHAR(36) NOT NULL,
  gmail_message_id VARCHAR(64) NOT NULL,
  gmail_thread_id VARCHAR(64) NOT NULL,
  thread_id CHAR(36) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_saved_account_message (account_id, gmail_message_id),
  KEY idx_saved_user (user_id, created_at),
  CONSTRAINT fk_saved_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_saved_account FOREIGN KEY (account_id) REFERENCES mail_accounts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Dismissal suppression only: never stores the code itself.
CREATE TABLE IF NOT EXISTS otp_dismissals (
  account_id CHAR(36) NOT NULL,
  gmail_message_id VARCHAR(64) NOT NULL,
  dismissed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (account_id, gmail_message_id),
  CONSTRAINT fk_otp_dismissals_account FOREIGN KEY (account_id) REFERENCES mail_accounts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Send idempotency: lets the server verify an ambiguous timeout before retrying.
CREATE TABLE IF NOT EXISTS send_attempts (
  idempotency_key VARCHAR(80) NOT NULL,
  account_id CHAR(36) NOT NULL,
  message_id_header VARCHAR(320) NOT NULL,
  status ENUM('pending', 'sent', 'failed', 'unknown') NOT NULL DEFAULT 'pending',
  gmail_message_id VARCHAR(64) NULL,
  error_code VARCHAR(64) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (idempotency_key),
  KEY idx_send_attempts_account (account_id, created_at),
  CONSTRAINT fk_send_attempts_account FOREIGN KEY (account_id) REFERENCES mail_accounts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
