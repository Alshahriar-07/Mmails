import crypto from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import { config } from '../config/env';
import { execute, queryOne } from '../db/pool';
import { escapeHtml } from '../lib/email-html';
import { ApiError } from '../lib/errors';
import { logger } from '../lib/logger';
import { buildMimeMessage, sanitizeFilename, type OutgoingAttachment } from '../lib/mime';
import type { MessageMetadata } from '../lib/types';
import type { MailAccount } from './accounts';
import { GmailApiError, GmailClient } from './gmail/client';
import { recordOutgoingMessage } from './sync';

export interface ComposeAttachment {
  filename: string;
  mimeType: string;
  data: string;
}

export interface ComposeInput {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  attachments: ComposeAttachment[];
  threadId?: string | null;
  inReplyTo?: string | null;
  references?: string[] | null;
}

export interface SendInput extends ComposeInput {
  idempotencyKey: string;
  draftId?: string | null;
}

const BLOCKED_EXTENSIONS = new Set([
  'exe', 'bat', 'cmd', 'com', 'scr', 'pif', 'msi', 'js', 'jse', 'vbs', 'vbe', 'wsf', 'wsh',
  'ps1', 'ps2', 'jar', 'sh', 'bash', 'app', 'dll', 'cpl', 'hta', 'lnk', 'reg', 'iso', 'img',
  'docm', 'xlsm', 'pptm',
]);

const BLOCKED_MIME = /^(application\/(x-msdownload|x-executable|x-sh|x-shockwave-flash|x-bat|vnd\.microsoft\.portable-executable)|text\/javascript|application\/javascript)$/i;

const MAX_TOTAL_ATTACHMENT_BYTES = 20 * 1024 * 1024;
const MAX_RECIPIENTS = 50;

function validateRecipients(input: ComposeInput): void {
  const all = [...input.to, ...input.cc, ...input.bcc];
  if (all.length === 0) {
    throw ApiError.badRequest('Add at least one recipient before sending.');
  }
  if (all.length > MAX_RECIPIENTS) {
    throw ApiError.badRequest(`A message can have at most ${MAX_RECIPIENTS} recipients.`);
  }
}

export function validateAttachments(
  attachments: ComposeAttachment[],
): Array<OutgoingAttachment & { size: number }> {
  let total = 0;
  const prepared: Array<OutgoingAttachment & { size: number }> = [];

  for (const attachment of attachments) {
    const filename = sanitizeFilename(attachment.filename);
    if (!filename || filename === 'attachment') {
      throw new ApiError(400, 'attachment_invalid', 'Each attachment needs a safe file name.');
    }

    const extension = filename.includes('.') ? filename.split('.').pop()!.toLowerCase() : '';
    if (BLOCKED_EXTENSIONS.has(extension) || BLOCKED_MIME.test(attachment.mimeType)) {
      throw new ApiError(
        400,
        'attachment_invalid',
        `“${filename}” is a file type Mmails does not send for safety reasons.`,
      );
    }

    const raw = attachment.data.includes(',') ? attachment.data.split(',').pop() ?? '' : attachment.data;
    if (!/^[A-Za-z0-9+/=\s_-]+$/.test(raw)) {
      throw new ApiError(400, 'attachment_invalid', `“${filename}” could not be read.`);
    }

    let content: Buffer;
    try {
      content = Buffer.from(raw, 'base64');
    } catch {
      throw new ApiError(400, 'attachment_invalid', `“${filename}” could not be decoded.`);
    }

    if (content.length === 0) {
      throw new ApiError(400, 'attachment_invalid', `“${filename}” is empty.`);
    }
    if (content.length > config.attachments.maxBytes) {
      throw new ApiError(
        413,
        'attachment_invalid',
        `“${filename}” is larger than the ${Math.round(config.attachments.maxBytes / (1024 * 1024))} MB limit.`,
      );
    }

    total += content.length;
    if (total > MAX_TOTAL_ATTACHMENT_BYTES) {
      throw new ApiError(413, 'attachment_invalid', 'Attachments total more than the 20 MB limit.');
    }

    prepared.push({ filename, mimeType: attachment.mimeType, content, size: content.length });
  }

  return prepared;
}

function linkify(text: string): string {
  return text.replace(/(https?:\/\/[^\s<]+)/g, (url) => {
    const safe = escapeHtml(url);
    return `<a href="${safe}" target="_blank" rel="noopener noreferrer">${safe}</a>`;
  });
}

export function bodyToHtml(body: string): string {
  const blocks = body.split(/\n{2,}/);
  return blocks
    .map((block) => `<p>${linkify(escapeHtml(block)).replace(/\n/g, '<br />')}</p>`)
    .join('\n');
}

function buildMessage(account: MailAccount, input: ComposeInput) {
  const attachments = validateAttachments(input.attachments);
  return buildMimeMessage({
    fromEmail: account.email,
    fromName: account.displayName,
    to: input.to,
    cc: input.cc,
    bcc: input.bcc,
    subject: input.subject,
    text: input.body,
    html: bodyToHtml(input.body),
    inReplyTo: input.inReplyTo ?? null,
    references: input.references ?? null,
    attachments,
  });
}

export interface DraftResult {
  draftId: string;
  savedAt: string;
}

export async function saveDraft(
  account: MailAccount,
  input: ComposeInput,
  draftId?: string | null,
): Promise<DraftResult> {
  const built = buildMessage(account, input);
  const client = new GmailClient(account.id);

  try {
    if (draftId) {
      const updated = await client.updateDraft(draftId, built.raw, input.threadId ?? undefined);
      return { draftId: updated.id, savedAt: new Date().toISOString() };
    }
    const created = await client.createDraft(built.raw, input.threadId ?? undefined);
    return { draftId: created.id, savedAt: new Date().toISOString() };
  } catch (error) {
    if (draftId && error instanceof GmailApiError && error.status === 404) {
      const created = await client.createDraft(built.raw, input.threadId ?? undefined);
      return { draftId: created.id, savedAt: new Date().toISOString() };
    }
    throw error;
  }
}

interface SendAttemptRow extends RowDataPacket {
  idempotency_key: string;
  account_id: string;
  message_id_header: string;
  status: 'pending' | 'sent' | 'failed' | 'unknown';
  gmail_message_id: string | null;
  created_at: Date;
}

export type SendStatus = 'sent' | 'already_sent';

export interface SendResult {
  status: SendStatus;
  gmailMessageId: string;
  gmailThreadId: string | null;
}

async function findPriorAttempt(accountId: string, key: string): Promise<SendAttemptRow | null> {
  return queryOne<SendAttemptRow>(
    `SELECT idempotency_key, account_id, message_id_header, status, gmail_message_id, created_at
     FROM send_attempts WHERE idempotency_key = ? AND account_id = ?`,
    [key, accountId],
  );
}

async function markAttempt(
  key: string,
  status: SendAttemptRow['status'],
  gmailMessageId: string | null,
  errorCode: string | null,
): Promise<void> {
  await execute(
    'UPDATE send_attempts SET status = ?, gmail_message_id = ?, error_code = ? WHERE idempotency_key = ?',
    [status, gmailMessageId, errorCode, key],
  );
}

async function verifySent(client: GmailClient, messageIdHeader: string): Promise<string | null> {
  try {
    const found = await client.findByMessageIdHeader(messageIdHeader);
    return found.messages?.[0]?.id ?? null;
  } catch (error) {
    logger.warn('send_verification_failed', { error });
    return null;
  }
}

async function recordSentLocally(
  account: MailAccount,
  input: ComposeInput,
  sent: { id: string; threadId?: string },
): Promise<void> {
  try {
    const snippet = input.body.replace(/\s+/g, ' ').trim().slice(0, 180);
    const metadata: MessageMetadata = {
      gmailMessageId: sent.id,
      gmailThreadId: input.threadId ?? sent.threadId ?? sent.id,
      fromName: account.displayName,
      fromEmail: account.email,
      toEmails: input.to,
      ccEmails: input.cc,
      subject: input.subject || null,
      snippet: snippet || null,
      internalDate: new Date(),
      labelIds: ['SENT'],
      isUnread: false,
      isStarred: false,
      hasAttachments: input.attachments.length > 0,
      attachments: [],
      headers: {},
      sizeEstimate: input.body.length,
    };
    await recordOutgoingMessage(account.id, metadata);
  } catch (error) {
    logger.warn('sent_message_local_record_failed', { error });
  }
}

/**
 * Sends through Gmail exactly once per idempotency key. On an ambiguous failure
 * (network/timeout/5xx) the Message-ID is searched in Gmail before reporting an
 * error, so the client never blindly resends a delivered message.
 */
export async function sendEmail(account: MailAccount, input: SendInput): Promise<SendResult> {
  validateRecipients(input);

  const prior = await findPriorAttempt(account.id, input.idempotencyKey);
  if (prior) {
    if (prior.status === 'sent' && prior.gmail_message_id) {
      return { status: 'already_sent', gmailMessageId: prior.gmail_message_id, gmailThreadId: input.threadId ?? null };
    }

    if (prior.status === 'pending' || prior.status === 'unknown') {
      const client = new GmailClient(account.id);
      const delivered = await verifySent(client, prior.message_id_header);
      if (delivered) {
        await markAttempt(prior.idempotency_key, 'sent', delivered, null);
        return { status: 'already_sent', gmailMessageId: delivered, gmailThreadId: input.threadId ?? null };
      }
      const ageMs = Date.now() - new Date(prior.created_at).getTime();
      if (prior.status === 'pending' && ageMs < 20_000) {
        throw new ApiError(409, 'conflict', 'This message is already being sent. Give it a moment.');
      }
      await markAttempt(prior.idempotency_key, 'unknown', null, 'ambiguous_timeout');
      throw new ApiError(
        502,
        'send_unknown',
        'We could not confirm whether this message was sent. Check Gmail Sent before trying again.',
        { details: { checkSent: true } },
      );
    }
  }

  const built = buildMessage(account, input);

  await execute(
    `INSERT INTO send_attempts (idempotency_key, account_id, message_id_header, status)
     VALUES (?, ?, ?, 'pending')
     ON DUPLICATE KEY UPDATE message_id_header = VALUES(message_id_header), status = 'pending',
       gmail_message_id = NULL, error_code = NULL, created_at = NOW(3)`,
    [input.idempotencyKey, account.id, built.messageId],
  );

  const client = new GmailClient(account.id);

  try {
    const sent = await client.sendMessage(built.raw, input.threadId ?? undefined);
    await markAttempt(input.idempotencyKey, 'sent', sent.id, null);
    if (input.draftId) {
      await client.deleteDraft(input.draftId).catch(() => undefined);
    }
    await recordSentLocally(account, input, { id: sent.id, threadId: sent.threadId });
    logger.info('message_sent', { accountId: account.id, recipients: input.to.length + input.cc.length + input.bcc.length });
    return { status: 'sent', gmailMessageId: sent.id, gmailThreadId: sent.threadId ?? input.threadId ?? null };
  } catch (error) {
    const delivered = await verifySent(client, built.messageId);
    if (delivered) {
      await markAttempt(input.idempotencyKey, 'sent', delivered, null);
      if (input.draftId) await client.deleteDraft(input.draftId).catch(() => undefined);
      await recordSentLocally(account, input, { id: delivered, threadId: input.threadId ?? undefined });
      return { status: 'already_sent', gmailMessageId: delivered, gmailThreadId: input.threadId ?? null };
    }

    const code = error instanceof GmailApiError ? error.reason : 'unknown';
    await markAttempt(input.idempotencyKey, 'failed', null, String(code).slice(0, 64));
    logger.warn('message_send_failed', { accountId: account.id, reason: code });

    if (error instanceof GmailApiError && error.status === 429) {
      throw new ApiError(429, 'gmail_quota', 'Gmail is rate limiting sending right now. Your draft is safe — try again shortly.', {
        retryable: true,
      });
    }
    if (error instanceof GmailApiError && error.needsReauth) {
      throw new ApiError(401, 'needs_reauth', 'Gmail access expired. Reconnect your account to send this message.');
    }
    throw new ApiError(
      502,
      'send_unknown',
      'Sending failed. Mmails could not confirm delivery, so check Gmail Sent before retrying from your draft.',
      { details: { checkSent: true } },
    );
  }
}
