import type { AttachmentMeta, MessageMetadata, ParsedEmailContent } from '../../lib/types';
import type { GmailHeader, GmailMessage, GmailPart } from './types';

export const METADATA_HEADERS = [
  'From',
  'To',
  'Cc',
  'Subject',
  'Date',
  'Message-ID',
  'In-Reply-To',
  'References',
  'List-Unsubscribe',
  'List-Unsubscribe-Post',
  'Precedence',
  'Auto-Submitted',
  'Reply-To',
  'Content-Type',
];

export function findHeader(headers: GmailHeader[] | undefined, name: string): string | null {
  if (!headers) return null;
  const target = name.toLowerCase();
  const header = headers.find((candidate) => candidate.name.toLowerCase() === target);
  return header?.value ?? null;
}

export function headersToRecord(headers: GmailHeader[] | undefined): Record<string, string> {
  const record: Record<string, string> = {};
  for (const header of headers ?? []) {
    const key = header.name.toLowerCase();
    if (record[key] === undefined) record[key] = header.value;
  }
  return record;
}

export function splitAddresses(value: string | null | undefined): string[] {
  if (!value) return [];
  const results: string[] = [];
  let current = '';
  let inQuotes = false;
  let angleDepth = 0;

  for (const char of value) {
    if (char === '"') inQuotes = !inQuotes;
    else if (char === '<' && !inQuotes) angleDepth += 1;
    else if (char === '>' && !inQuotes && angleDepth > 0) angleDepth -= 1;

    if (char === ',' && !inQuotes && angleDepth === 0) {
      if (current.trim()) results.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  if (current.trim()) results.push(current.trim());
  return results;
}

export function parseAddress(value: string | null | undefined): { name: string | null; email: string | null } {
  const raw = (value ?? '').trim();
  if (!raw) return { name: null, email: null };
  const angle = /^(.*)<([^>]+)>\s*$/.exec(raw);
  if (angle) {
    const name = (angle[1] ?? '').trim().replace(/^"|"$/g, '').replace(/\\"/g, '"').trim();
    return { name: name || null, email: (angle[2] ?? '').trim().toLowerCase() || null };
  }
  const plainEmail = /[^\s<>,;"]+@[^\s<>,;"]+/.exec(raw);
  return { name: null, email: plainEmail ? plainEmail[0].toLowerCase() : null };
}

export function parseAddressList(value: string | null | undefined): string[] {
  return splitAddresses(value)
    .map((entry) => parseAddress(entry).email)
    .filter((email): email is string => Boolean(email));
}

function decodeBase64Url(data: string | undefined): string {
  if (!data) return '';
  return Buffer.from(data, 'base64url').toString('utf8');
}

function walkParts(part: GmailPart | undefined, visit: (part: GmailPart) => void): void {
  if (!part) return;
  visit(part);
  for (const child of part.parts ?? []) walkParts(child, visit);
}

function findTextBody(part: GmailPart | undefined, mimeType: string): string | null {
  if (!part) return null;
  if (part.mimeType === mimeType && part.body?.data) return decodeBase64Url(part.body.data);
  for (const child of part.parts ?? []) {
    const found = findTextBody(child, mimeType);
    if (found) return found;
  }
  return null;
}

export function extractAttachments(payload: GmailPart | undefined): AttachmentMeta[] {
  const attachments: AttachmentMeta[] = [];
  walkParts(payload, (part) => {
    if (!part.body?.attachmentId) return;
    const filename = part.filename?.trim();
    if (!filename) return;
    attachments.push({
      attachmentId: part.body.attachmentId,
      filename,
      mimeType: part.mimeType ?? 'application/octet-stream',
      size: part.body.size ?? 0,
      inline: Boolean(part.headers && findHeader(part.headers, 'Content-Disposition')?.toLowerCase().startsWith('inline')),
      contentId: part.headers ? findHeader(part.headers, 'Content-ID') : null,
    });
  });
  return attachments;
}

export function extractContent(message: GmailMessage): ParsedEmailContent {
  const payload = message.payload;
  const attachments = extractAttachments(payload);
  return {
    html: findTextBody(payload, 'text/html'),
    text: findTextBody(payload, 'text/plain'),
    attachments,
  };
}

export function toMessageMetadata(message: GmailMessage): MessageMetadata {
  const headers = message.payload?.headers;
  const from = parseAddress(findHeader(headers, 'From'));
  const labelIds = message.labelIds ?? [];
  const attachments = extractAttachments(message.payload);
  const internalDate = Number(message.internalDate ?? Date.now());

  return {
    gmailMessageId: message.id,
    gmailThreadId: message.threadId,
    fromName: from.name,
    fromEmail: from.email,
    toEmails: parseAddressList(findHeader(headers, 'To')),
    ccEmails: parseAddressList(findHeader(headers, 'Cc')),
    subject: findHeader(headers, 'Subject'),
    snippet: message.snippet ?? null,
    internalDate: new Date(Number.isFinite(internalDate) ? internalDate : Date.now()),
    labelIds,
    isUnread: labelIds.includes('UNREAD'),
    isStarred: labelIds.includes('STARRED'),
    hasAttachments: attachments.length > 0,
    attachments,
    headers: headersToRecord(headers),
    sizeEstimate: message.sizeEstimate ?? 0,
  };
}

export function isSentLabel(labelIds: string[] | undefined): boolean {
  return Boolean(labelIds?.includes('SENT'));
}

export function plainTextToHtml(text: string): string {
  const escape = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const paragraphs = text.split(/\n{2,}/).map((block) => `<p>${escape(block).replace(/\n/g, '<br />')}</p>`);
  return paragraphs.join('\n');
}
