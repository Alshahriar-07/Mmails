-- OAuth callback binding: the exact redirect_uri used at start must be reused at exchange.
ALTER TABLE oauth_states ADD COLUMN redirect_uri VARCHAR(512) NULL AFTER redirect_to;

-- One-time handoff from a public HTTPS callback to the HTTP LAN frontend.
-- The raw handoff token is never stored, only its SHA-256 hash.
CREATE TABLE IF NOT EXISTS oauth_handoffs (
  id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  origin VARCHAR(512) NOT NULL,
  destination VARCHAR(255) NOT NULL DEFAULT '/',
  expires_at DATETIME(3) NOT NULL,
  used_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uniq_oauth_handoff_hash (code_hash),
  KEY idx_oauth_handoff_expires (expires_at),
  CONSTRAINT fk_oauth_handoff_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
