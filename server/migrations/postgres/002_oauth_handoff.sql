ALTER TABLE oauth_states
  ADD COLUMN IF NOT EXISTS redirect_uri TEXT;

CREATE TABLE IF NOT EXISTS oauth_handoffs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  origin TEXT NOT NULL,
  destination TEXT NOT NULL DEFAULT '/',
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uniq_oauth_handoff_hash UNIQUE (code_hash)
);
CREATE INDEX IF NOT EXISTS idx_oauth_handoff_expires ON oauth_handoffs(expires_at);
ALTER TABLE oauth_handoffs ENABLE ROW LEVEL SECURITY;
