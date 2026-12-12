import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildMimeMessage, sanitizeFilename } from '../src/lib/mime';
import { buildEmailDocument, sanitizeEmailHtml } from '../src/lib/email-html';
import { decryptSecret, encryptSecret, hashToken } from '../src/lib/crypto';
import { redactSensitiveText } from '../src/lib/logger';
import { preparePostgresSql } from '../src/db/dialect';
import { validateProductionEnvironment } from '../src/config/env';
import { gmailPollerLockKey, waitForActivePolls } from '../src/services/sync-scheduler';
import { shouldRetryGmailRequest } from '../src/services/gmail/client';
import { isTrustedStateChange } from '../src/middleware/origin-check';

describe('MIME builder', () => {
  const built = buildMimeMessage({
    fromEmail: 'me@example.com',
    fromName: 'Mmails User',
    to: ['friend@example.com'],
    cc: ['cc@example.com'],
    bcc: ['hidden@example.com'],
    subject: 'Hello — “quoted” ✓',
    text: 'Plain body',
    html: '<p>Rich body</p>',
    inReplyTo: '<previous@example.com>',
    attachments: [
      { filename: '../evil?.txt', mimeType: 'text/plain', content: Buffer.from('attachment') },
    ],
  });

  const decoded = Buffer.from(built.raw, 'base64url').toString('utf8');

  it('encodes a valid RFC 5322 Message-ID', () => {
    expect(built.messageId).toMatch(/^<[0-9a-f-]{36}@example\.com>$/);
    expect(decoded).toContain(`Message-ID: ${built.messageId}`);
  });

  it('includes all recipients and threading headers', () => {
    expect(decoded).toContain('To: friend@example.com');
    expect(decoded).toContain('Cc: cc@example.com');
    expect(decoded).toContain('Bcc: hidden@example.com');
    expect(decoded).toContain('In-Reply-To: <previous@example.com>');
    expect(decoded).toContain('References: <previous@example.com>');
  });

  it('sends non-ASCII subjects RFC 2047 encoded', () => {
    expect(decoded).toContain('Subject: =?UTF-8?B?');
  });

  it('builds multipart mixed with a sanitized attachment name', () => {
    expect(decoded).toContain('multipart/mixed');
    expect(decoded).toContain('filename="evil.txt"');
    expect(decoded).not.toContain('../evil');
    expect(sanitizeFilename('..\\..\\window.exe')).toBe('window.exe');
  });

  it('does not allow CRLF header injection', () => {
    const injected = buildMimeMessage({
      fromEmail: 'me@example.com',
      to: ['friend@example.com'],
      subject: 'Hello\r\nBcc: attacker@example.com',
      text: 'body',
    });
    const raw = Buffer.from(injected.raw, 'base64url').toString('utf8');
    expect(raw).not.toMatch(/\r\nBcc: attacker@example\.com/);
  });
});

describe('email HTML sanitization', () => {
  const dirty = `
    <div onclick="steal()">
      <script>fetch('https://evil')</script>
      <style>body{display:none}</style>
      <form action="https://evil"><input name="password" /></form>
      <a href="javascript:alert(1)">click</a>
      <a href="https://example.com">ok</a>
      <img src="https://tracker.example/pixel.gif" onerror="alert(1)" width="1" height="1" />
      <iframe src="https://evil"></iframe>
    </div>`;

  const sanitized = sanitizeEmailHtml(dirty, { blockRemoteImages: true });

  it('removes scripts, forms, iframes and event handlers', () => {
    expect(sanitized).not.toContain('<script');
    expect(sanitized).not.toContain('<form');
    expect(sanitized).not.toContain('<iframe');
    expect(sanitized).not.toContain('javascript:');
    expect(sanitized).not.toContain('onclick');
    expect(sanitized).not.toContain('onerror');
  });

  it('blocks remote images but keeps the original source for opt-in', () => {
    expect(sanitized).toContain('data-mmails-blocked="1"');
    expect(sanitized).toContain('data-mmails-blocked-src="https://tracker.example/pixel.gif"');
    expect(sanitized).not.toMatch(/\ssrc="https:\/\/tracker/);
  });

  it('hardens links', () => {
    expect(sanitized).toContain('rel="noopener noreferrer nofollow"');
    expect(sanitized).toContain('target="_blank"');
  });

  it('wraps content in a restrictive CSP document', () => {
    const documentHtml = buildEmailDocument(sanitized, { allowRemoteImages: false });
    expect(documentHtml).toContain("default-src 'none'");
    expect(documentHtml).toContain('form-action');
  });
});

describe('PostgreSQL SQL adapter', () => {
  it('converts MySQL placeholders and time expressions', () => {
    const sql = preparePostgresSql(
      'SELECT * FROM sessions WHERE user_id = ? AND expires_at > NOW(3) AND expires_at < (NOW(3) - INTERVAL ? SECOND)',
    );
    expect(sql).toContain('user_id = $1');
    expect(sql).toContain('expires_at > CURRENT_TIMESTAMP');
    expect(sql).toContain("expires_at < (CURRENT_TIMESTAMP - ($2 * INTERVAL '1 second'))");
  });

  describe('CSRF origin protection', () => {
    it('requires an Origin header for unsafe production requests', () => {
      expect(isTrustedStateChange('POST', undefined, true)).toBe(false);
      expect(isTrustedStateChange('GET', undefined, true)).toBe(true);
    });
  });

  describe('Gmail poller', () => {
    it('uses a stable PostgreSQL advisory-lock key', () => {
      expect(gmailPollerLockKey()).toBe('mmails:gmail-poller');
    });

    it('waits for in-flight poll work before shutdown completes', async () => {
      let finish: (() => void) | null = null;
      const active = new Set<Promise<void>>([
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
      ]);
      let completed = false;
      const waiting = waitForActivePolls(active).then(() => {
        completed = true;
      });
      await Promise.resolve();
      expect(completed).toBe(false);
      finish?.();
      await waiting;
      expect(completed).toBe(true);
    });
  });

  describe('Gmail request retry safety', () => {
    it('does not retry POST send requests that may already have committed', () => {
      expect(shouldRetryGmailRequest('POST', '/v1/users/me/messages/send', 0, 3)).toBe(false);
      expect(shouldRetryGmailRequest('GET', '/v1/users/me/messages/123', 0, 3)).toBe(true);
    });
  });

  describe('production environment validation', () => {
    it('requires database, Google OAuth, and encryption settings in production', () => {
      expect(() => validateProductionEnvironment({
        NODE_ENV: 'production',
        DATABASE_URL: '',
        GOOGLE_CLIENT_ID: '',
        GOOGLE_CLIENT_SECRET: '',
        TOKEN_ENCRYPTION_KEY: '',
      })).toThrow(/DATABASE_URL|GOOGLE_CLIENT_ID|GOOGLE_CLIENT_SECRET|TOKEN_ENCRYPTION_KEY/);
    });

    it('rejects a placeholder PostgreSQL hostname before opening a database connection', () => {
      expect(() => validateProductionEnvironment({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:example-password@POOLER_HOST:5432/postgres',
        DATABASE_SSL: 'true',
        GOOGLE_CLIENT_ID: 'client-id',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        GOOGLE_REDIRECT_URI: 'https://mmails.vercel.app/api/auth/google/callback',
        TOKEN_ENCRYPTION_KEY: 'encryption-key',
      })).toThrow(/DATABASE_URL.*placeholder|placeholder.*DATABASE_URL/i);
    });

    it('rejects non-PostgreSQL database URLs', () => {
      expect(() => validateProductionEnvironment({
        NODE_ENV: 'production',
        DATABASE_URL: 'https://db.example.org/postgres',
        GOOGLE_CLIENT_ID: 'client-id',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        GOOGLE_REDIRECT_URI: 'https://mmails.vercel.app/api/auth/google/callback',
        TOKEN_ENCRYPTION_KEY: 'encryption-key',
      })).toThrow(/DATABASE_URL must contain complete PostgreSQL connection details/i);
    });

    it('does not allow PostgreSQL SSL to be disabled in production', () => {
      expect(() => validateProductionEnvironment({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:test-password@localhost:5432/postgres',
        DATABASE_SSL: 'false',
        GOOGLE_CLIENT_ID: 'client-id',
        GOOGLE_CLIENT_SECRET: 'client-secret',
        GOOGLE_REDIRECT_URI: 'https://mmails.vercel.app/api/auth/google/callback',
        TOKEN_ENCRYPTION_KEY: 'encryption-key',
      })).toThrow(/DATABASE_SSL.*true/i);
    });
  });

  describe('PostgreSQL migrations', () => {
    it('contains repeatable PostgreSQL-only migrations with no MySQL constructs', () => {
      const migrationDir = path.resolve(__dirname, '../migrations/postgres');
      expect(fs.existsSync(migrationDir)).toBe(true);
      const files = fs.readdirSync(migrationDir).filter((file) => file.endsWith('.sql')).sort();
      expect(files.length).toBeGreaterThanOrEqual(2);
      const sql = files.map((file) => fs.readFileSync(path.join(migrationDir, file), 'utf8')).join('\n');
      expect(sql).not.toMatch(/ENGINE=|TINYINT|DATETIME\(|ENUM\(|ON UPDATE CURRENT_TIMESTAMP|CHAR\(/i);
      expect(sql).toContain('ENABLE ROW LEVEL SECURITY');
    });

    describe('MySQL to PostgreSQL migration', () => {
      it('is an insert-only, source-preserving migration tool', () => {
        const scriptPath = path.resolve(__dirname, '../src/db/migrate-mysql-to-postgres.ts');
        expect(fs.existsSync(scriptPath)).toBe(true);
        const script = fs.readFileSync(scriptPath, 'utf8');
        expect(script).toContain('ON CONFLICT DO NOTHING');
        expect(script).not.toMatch(/\b(TRUNCATE|DROP TABLE|DELETE FROM)\b/i);
      });
    });
  });

  it('converts MySQL insert-ignore to PostgreSQL conflict-ignore', () => {
    const sql = preparePostgresSql(
      'INSERT IGNORE INTO sync_states (account_id) VALUES (?)',
    );
    expect(sql).toBe(
      'INSERT INTO sync_states (account_id) VALUES ($1) ON CONFLICT DO NOTHING',
    );
  });

  it('converts MySQL upserts and IF expressions', () => {
    const sql = preparePostgresSql(
      `INSERT INTO otp_dismissals (account_id, gmail_message_id) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE dismissed_at = NOW(3)`,
    );
    expect(sql).toContain('ON CONFLICT (account_id, gmail_message_id) DO UPDATE');
    expect(sql).not.toContain('ON DUPLICATE');
    expect(sql).toContain('dismissed_at = CURRENT_TIMESTAMP');

    const conditional = preparePostgresSql(
      'UPDATE mail_messages SET category = IF(category_source = ?, category, ?) WHERE id = ?',
    );
    expect(conditional).toContain("CASE WHEN category_source = $1 THEN category ELSE $2 END");
  });

  it('uses account and idempotency key as the send-attempt conflict target', () => {
    const sql = preparePostgresSql(
      `INSERT INTO send_attempts (idempotency_key, account_id, message_id_header, status)
       VALUES (?, ?, ?, 'pending')
       ON DUPLICATE KEY UPDATE status = 'pending'`,
    );
    expect(sql).toContain('ON CONFLICT (account_id, idempotency_key) DO UPDATE');
  });
});

describe('token cryptography', () => {
  it('round-trips encrypted secrets', () => {
    const token = 'refresh-token-value';
    const encrypted = encryptSecret(token);
    expect(encrypted).not.toContain(token);
    expect(encrypted.startsWith('v1:')).toBe(true);
    expect(decryptSecret(encrypted)).toBe(token);
  });

  it('rejects tampered ciphertext', () => {
    const encrypted = encryptSecret('secret');
    const parts = encrypted.split(':');
    const ciphertext = parts[3] ?? '';
    parts[3] = `${ciphertext.slice(0, -2)}AA`;
    expect(() => decryptSecret(parts.join(':'))).toThrow();
  });

  it('hashes session tokens deterministically without exposing them', () => {
    const token = 'session-token';
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).toHaveLength(64);
    expect(hashToken(token)).not.toContain(token);
  });
});

describe('log redaction', () => {
  it('masks verification codes, bearer tokens and JWTs', () => {
    const redacted = redactSensitiveText(
      'code 482913 failed with Bearer abc.def eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturevalue',
    );
    expect(redacted).not.toContain('482913');
    expect(redacted).toContain('[redacted-code]');
    expect(redacted).toContain('Bearer [redacted]');
    expect(redacted).toContain('[redacted-jwt]');
  });
});
