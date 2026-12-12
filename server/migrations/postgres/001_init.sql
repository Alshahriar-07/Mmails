CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT,
  picture_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_users_google_sub UNIQUE (google_sub),
  CONSTRAINT uq_users_email UNIQUE (email)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  user_agent TEXT,
  ip_hash TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_sessions_token_hash UNIQUE (token_hash)
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS mail_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'gmail' CHECK (provider = 'gmail'),
  email TEXT NOT NULL,
  google_sub TEXT NOT NULL,
  display_name TEXT,
  avatar_url TEXT,
  status TEXT NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'needs_reauth', 'disconnected', 'error')),
  sync_enabled SMALLINT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_mail_accounts_user_email UNIQUE (user_id, email),
  CONSTRAINT uq_mail_accounts_google_sub UNIQUE (google_sub)
);
CREATE INDEX IF NOT EXISTS idx_mail_accounts_user ON mail_accounts(user_id);

CREATE TABLE IF NOT EXISTS oauth_credentials (
  account_id TEXT PRIMARY KEY REFERENCES mail_accounts(id) ON DELETE CASCADE,
  refresh_token_enc TEXT NOT NULL,
  access_token_enc TEXT,
  access_token_expires_at TIMESTAMPTZ,
  scope TEXT NOT NULL DEFAULT '',
  token_type TEXT NOT NULL DEFAULT 'Bearer',
  encryption_key_version SMALLINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state_hash TEXT PRIMARY KEY,
  code_verifier_enc TEXT NOT NULL,
  redirect_to TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_oauth_states_expires ON oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS mail_threads (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
  gmail_thread_id TEXT NOT NULL,
  subject TEXT,
  snippet TEXT,
  participants JSONB,
  participant_name TEXT,
  participant_email TEXT,
  last_message_at TIMESTAMPTZ NOT NULL,
  message_count INTEGER NOT NULL DEFAULT 0,
  unread_count INTEGER NOT NULL DEFAULT 0,
  has_attachments SMALLINT NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT 'inbox'
    CHECK (category IN ('inbox', 'auth', 'channels', 'github', 'others')),
  category_source TEXT NOT NULL DEFAULT 'default'
    CHECK (category_source IN ('default', 'rule', 'manual', 'auth_detection')),
  category_reason TEXT,
  matched_rule_id TEXT,
  update_kind TEXT CHECK (update_kind IS NULL OR update_kind IN ('social', 'promotions', 'newsletters')),
  is_archived SMALLINT NOT NULL DEFAULT 0,
  is_trashed SMALLINT NOT NULL DEFAULT 0,
  is_starred SMALLINT NOT NULL DEFAULT 0,
  labels JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_threads_account_gmail UNIQUE (account_id, gmail_thread_id)
);
CREATE INDEX IF NOT EXISTS idx_threads_list ON mail_threads(account_id, category, is_archived, last_message_at);
CREATE INDEX IF NOT EXISTS idx_threads_updates ON mail_threads(account_id, update_kind, last_message_at);
CREATE INDEX IF NOT EXISTS idx_threads_unread ON mail_threads(account_id, unread_count);

CREATE TABLE IF NOT EXISTS mail_messages (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
  thread_id TEXT NOT NULL REFERENCES mail_threads(id) ON DELETE CASCADE,
  gmail_message_id TEXT NOT NULL,
  gmail_thread_id TEXT NOT NULL,
  from_name TEXT,
  from_email TEXT,
  to_emails JSONB,
  cc_emails JSONB,
  subject TEXT,
  snippet TEXT,
  internal_date TIMESTAMPTZ NOT NULL,
  label_ids JSONB,
  is_unread SMALLINT NOT NULL DEFAULT 0,
  has_attachments SMALLINT NOT NULL DEFAULT 0,
  attachments JSONB,
  size_estimate INTEGER,
  category TEXT NOT NULL DEFAULT 'inbox'
    CHECK (category IN ('inbox', 'auth', 'channels', 'github', 'others')),
  category_source TEXT NOT NULL DEFAULT 'default'
    CHECK (category_source IN ('default', 'rule', 'manual', 'auth_detection')),
  category_reason TEXT,
  update_kind TEXT CHECK (update_kind IS NULL OR update_kind IN ('social', 'promotions', 'newsletters')),
  is_starred SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_messages_account_gmail UNIQUE (account_id, gmail_message_id)
);
CREATE INDEX IF NOT EXISTS idx_messages_thread ON mail_messages(thread_id, internal_date);
CREATE INDEX IF NOT EXISTS idx_messages_account_date ON mail_messages(account_id, internal_date);
CREATE INDEX IF NOT EXISTS idx_messages_category ON mail_messages(account_id, category, internal_date);

CREATE TABLE IF NOT EXISTS category_rules (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  enabled SMALLINT NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  condition_type TEXT NOT NULL CHECK (condition_type IN ('sender', 'domain', 'subject', 'gmail_label')),
  condition_value TEXT NOT NULL,
  target_category TEXT NOT NULL CHECK (target_category IN ('inbox', 'auth', 'channels', 'github', 'others')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_rules_account_position ON category_rules(account_id, enabled, position);

CREATE TABLE IF NOT EXISTS message_category_overrides (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
  thread_id TEXT NOT NULL REFERENCES mail_threads(id) ON DELETE CASCADE,
  scope_message_id TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (category IN ('inbox', 'auth', 'channels', 'github', 'others')),
  previous_category TEXT CHECK (previous_category IS NULL OR previous_category IN ('inbox', 'auth', 'channels', 'github', 'others')),
  reason TEXT,
  rule_id TEXT REFERENCES category_rules(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_override_scope UNIQUE (account_id, thread_id, scope_message_id)
);
CREATE INDEX IF NOT EXISTS idx_overrides_rule ON message_category_overrides(rule_id);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
  accent TEXT NOT NULL DEFAULT 'blue',
  text_size TEXT NOT NULL DEFAULT 'default' CHECK (text_size IN ('small', 'default', 'large')),
  density TEXT NOT NULL DEFAULT 'comfortable' CHECK (density IN ('comfortable', 'compact')),
  page_size SMALLINT NOT NULL DEFAULT 25,
  default_category TEXT NOT NULL DEFAULT 'inbox',
  category_order JSONB,
  category_visibility JSONB,
  sender_grouping SMALLINT NOT NULL DEFAULT 1,
  show_unread_counts SMALLINT NOT NULL DEFAULT 1,
  otp_popup_enabled SMALLINT NOT NULL DEFAULT 1,
  otp_window_minutes SMALLINT NOT NULL DEFAULT 5,
  otp_copy_confirmation SMALLINT NOT NULL DEFAULT 1,
  otp_suppress_minutes SMALLINT NOT NULL DEFAULT 30,
  remote_images TEXT NOT NULL DEFAULT 'block' CHECK (remote_images IN ('block', 'ask', 'allow')),
  notifications_in_app SMALLINT NOT NULL DEFAULT 1,
  notifications_browser SMALLINT NOT NULL DEFAULT 0,
  notifications_categories JSONB,
  analytics_enabled SMALLINT NOT NULL DEFAULT 0,
  sync_poll_enabled SMALLINT NOT NULL DEFAULT 1,
  reduced_motion SMALLINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sync_states (
  account_id TEXT PRIMARY KEY REFERENCES mail_accounts(id) ON DELETE CASCADE,
  history_id TEXT,
  initial_sync_completed_at TIMESTAMPTZ,
  last_sync_started_at TIMESTAMPTZ,
  last_sync_completed_at TIMESTAMPTZ,
  last_sync_error TEXT,
  sync_status TEXT NOT NULL DEFAULT 'idle'
    CHECK (sync_status IN ('idle', 'syncing', 'error', 'needs_reauth')),
  initial_page_token TEXT,
  oldest_message_at TIMESTAMPTZ,
  oldest_page_token TEXT,
  older_sync_exhausted SMALLINT NOT NULL DEFAULT 0,
  last_polled_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS saved_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
  gmail_message_id TEXT NOT NULL,
  gmail_thread_id TEXT NOT NULL,
  thread_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_saved_account_message UNIQUE (account_id, gmail_message_id)
);
CREATE INDEX IF NOT EXISTS idx_saved_user ON saved_items(user_id, created_at);

CREATE TABLE IF NOT EXISTS otp_dismissals (
  account_id TEXT NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
  gmail_message_id TEXT NOT NULL,
  dismissed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (account_id, gmail_message_id)
);

CREATE TABLE IF NOT EXISTS send_attempts (
  idempotency_key TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES mail_accounts(id) ON DELETE CASCADE,
  message_id_header TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'failed', 'unknown')),
  gmail_message_id TEXT,
  error_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (account_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_send_attempts_account ON send_attempts(account_id, created_at);

CREATE OR REPLACE FUNCTION set_mmails_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'users', 'sessions', 'mail_accounts', 'oauth_credentials', 'mail_threads',
    'mail_messages', 'category_rules', 'user_settings', 'sync_states', 'send_attempts'
  ]
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS trg_set_updated_at ON %I',
      table_name
    );
    EXECUTE format(
      'CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON %I
       FOR EACH ROW EXECUTE FUNCTION set_mmails_updated_at()',
      table_name
    );
  END LOOP;
END;
$$;

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'users', 'sessions', 'mail_accounts', 'oauth_credentials', 'oauth_states',
    'mail_threads', 'mail_messages', 'category_rules', 'message_category_overrides',
    'user_settings', 'sync_states', 'saved_items', 'otp_dismissals', 'send_attempts'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
  END LOOP;
END;
$$;
