import { describe, expect, it } from 'vitest';
import { buildMimeMessage, sanitizeFilename } from '../src/lib/mime';
import { buildEmailDocument, sanitizeEmailHtml } from '../src/lib/email-html';
import { decryptSecret, encryptSecret, hashToken } from '../src/lib/crypto';
import { redactSensitiveText } from '../src/lib/logger';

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
