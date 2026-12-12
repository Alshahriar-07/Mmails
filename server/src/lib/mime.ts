import crypto from 'node:crypto';

export interface OutgoingAttachment {
  filename: string;
  mimeType: string;
  content: Buffer;
}

export interface OutgoingMessage {
  fromEmail: string;
  fromName?: string | null;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string | null;
  inReplyTo?: string | null;
  references?: string[] | null;
  attachments?: OutgoingAttachment[];
}

export interface BuiltMessage {
  /** base64url encoded RFC 5322 message, ready for Gmail's `raw` field. */
  raw: string;
  messageId: string;
  mime: string;
}

const CRLF = '\r\n';

/** Safe attachment filename: no path components, control characters or leading dots. */
export function sanitizeFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? 'attachment';
  const cleaned = base
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .replace(/^\.+/, '')
    .trim();
  const result = cleaned.slice(0, 160) || 'attachment';
  return result;
}

function needsEncoding(value: string): boolean {
  return /[^\x20-\x7e]/.test(value);
}

function encodeHeaderValue(value: string): string {
  const singleLine = value.replace(/[\r\n]+/g, ' ').trim();
  if (!needsEncoding(singleLine)) return singleLine;
  return `=?UTF-8?B?${Buffer.from(singleLine, 'utf8').toString('base64')}?=`;
}

function formatAddress(email: string, name?: string | null): string {
  if (!name) return email;
  const cleanName = name.replace(/[\r\n"<>]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleanName) return email;
  return `${encodeHeaderValue(cleanName)} <${email}>`;
}

function foldBase64(base64: string): string {
  const chunks: string[] = [];
  for (let i = 0; i < base64.length; i += 76) chunks.push(base64.slice(i, i + 76));
  return chunks.join(CRLF);
}

function randomToken(bytes = 12): string {
  return crypto.randomBytes(bytes).toString('hex');
}

function wrapBase64(value: string): string {
  return foldBase64(value);
}

export function buildMimeMessage(input: OutgoingMessage): BuiltMessage {
  const boundaryMixed = `--=_mmails_mixed_${randomToken()}`;
  const boundaryAlternative = `--=_mmails_alt_${randomToken()}`;
  const domain = input.fromEmail.split('@')[1] ?? 'mmails.local';
  const messageId = `<${crypto.randomUUID()}@${domain}>`;

  const headers: string[] = [];
  headers.push(`From: ${formatAddress(input.fromEmail, input.fromName)}`);
  headers.push(`To: ${input.to.map((email) => formatAddress(email)).join(', ')}`);
  if (input.cc?.length) headers.push(`Cc: ${input.cc.map((email) => formatAddress(email)).join(', ')}`);
  if (input.bcc?.length) headers.push(`Bcc: ${input.bcc.map((email) => formatAddress(email)).join(', ')}`);
  headers.push(`Subject: ${encodeHeaderValue(input.subject || '(no subject)')}`);
  headers.push(`Date: ${new Date().toUTCString()}`);
  headers.push(`Message-ID: ${messageId}`);
  if (input.inReplyTo) {
    const clean = input.inReplyTo.replace(/[\r\n]+/g, '').trim();
    headers.push(`In-Reply-To: ${clean}`);
    const references = [...(input.references ?? []), clean].filter(Boolean);
    headers.push(`References: ${Array.from(new Set(references)).join(' ')}`);
  } else if (input.references?.length) {
    headers.push(`References: ${input.references.join(' ')}`);
  }
  headers.push('MIME-Version: 1.0');

  const textPart =
    `Content-Type: text/plain; charset="UTF-8"${CRLF}` +
    `Content-Transfer-Encoding: base64${CRLF}${CRLF}` +
    wrapBase64(Buffer.from(input.text || ' ', 'utf8').toString('base64'));

  let bodyPart: string;
  if (input.html) {
    const htmlPart =
      `Content-Type: text/html; charset="UTF-8"${CRLF}` +
      `Content-Transfer-Encoding: base64${CRLF}${CRLF}` +
      wrapBase64(Buffer.from(input.html, 'utf8').toString('base64'));
    bodyPart =
      `Content-Type: multipart/alternative; boundary="${boundaryAlternative}"${CRLF}${CRLF}` +
      `--${boundaryAlternative}${CRLF}${textPart}${CRLF}` +
      `--${boundaryAlternative}${CRLF}${htmlPart}${CRLF}` +
      `--${boundaryAlternative}--`;
  } else {
    bodyPart = textPart;
  }

  const attachments = input.attachments ?? [];
  let mime: string;

  if (attachments.length > 0) {
    headers.push(`Content-Type: multipart/mixed; boundary="${boundaryMixed}"`);
    const parts = [`--${boundaryMixed}${CRLF}${bodyPart}`];
    for (const attachment of attachments) {
      const filename = sanitizeFilename(attachment.filename);
      const encodedName = needsEncoding(filename)
        ? `filename*=UTF-8''${encodeURIComponent(filename)}`
        : `filename="${filename.replace(/"/g, '')}"`;
      const encodedType = attachment.mimeType || 'application/octet-stream';
      parts.push(
        `--${boundaryMixed}${CRLF}` +
          `Content-Type: ${encodedType}; name="${filename.replace(/"/g, '')}"${CRLF}` +
          `Content-Transfer-Encoding: base64${CRLF}` +
          `Content-Disposition: attachment; ${encodedName}${CRLF}${CRLF}` +
          wrapBase64(attachment.content.toString('base64')),
      );
    }
    parts.push(`--${boundaryMixed}--`);
    mime = `${headers.join(CRLF)}${CRLF}${CRLF}${parts.join(CRLF)}`;
  } else {
    if (input.html) {
      headers.push(`Content-Type: multipart/alternative; boundary="${boundaryAlternative}"`);
      mime = `${headers.join(CRLF)}${CRLF}${CRLF}${bodyPart}`;
    } else {
      headers.push('Content-Type: text/plain; charset="UTF-8"');
      headers.push('Content-Transfer-Encoding: base64');
      mime = `${headers.join(CRLF)}${CRLF}${CRLF}${wrapBase64(Buffer.from(input.text || ' ', 'utf8').toString('base64'))}`;
    }
  }

  return {
    raw: Buffer.from(mime, 'utf8').toString('base64url'),
    messageId,
    mime,
  };
}
