import crypto from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import { config } from '../config/env';
import { execute, parseJsonColumn, query, queryOne } from '../db/pool';
import { buildEmailDocument, sanitizeEmailHtml } from '../lib/email-html';
import { ApiError } from '../lib/errors';
import { sanitizeFilename } from '../lib/mime';
import type { AttachmentMeta, Category, UpdateKind } from '../lib/types';
import { GmailClient } from './gmail/client';
import { extractContent, findHeader, plainTextToHtml } from './gmail/parse';

export interface ThreadDto {
  id: string;
  gmailThreadId: string;
  subject: string | null;
  snippet: string | null;
  participant: { name: string | null; email: string | null };
  participants: Array<{ name: string | null; email: string | null }>;
  lastMessageAt: string;
  messageCount: number;
  unreadCount: number;
  hasAttachments: boolean;
  category: Category;
  categorySource: string;
  categoryReason: string | null;
  updateKind: UpdateKind | null;
  isArchived: boolean;
  isTrashed: boolean;
  isStarred: boolean;
  saved: boolean;
}

interface ThreadRow extends RowDataPacket {
  id: string;
  gmail_thread_id: string;
  subject: string | null;
  snippet: string | null;
  participants: unknown;
  participant_name: string | null;
  participant_email: string | null;
  last_message_at: Date;
  message_count: number;
  unread_count: number;
  has_attachments: number;
  category: Category;
  category_source: string;
  category_reason: string | null;
  update_kind: UpdateKind | null;
  is_archived: number;
  is_trashed: number;
  is_starred: number;
  saved_flag?: number;
}

interface MessageRow extends RowDataPacket {
  id: string;
  gmail_message_id: string;
  from_name: string | null;
  from_email: string | null;
  to_emails: unknown;
  cc_emails: unknown;
  subject: string | null;
  snippet: string | null;
  internal_date: Date;
  is_unread: number;
  is_starred: number;
  has_attachments: number;
  attachments: unknown;
  label_ids: unknown;
}

function toStringArray(value: unknown): string[] {
  const parsed = parseJsonColumn<unknown>(value, []);
  return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
}

function toParticipants(value: unknown): Array<{ name: string | null; email: string | null }> {
  const parsed = parseJsonColumn<unknown>(value, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      name: typeof item.name === 'string' ? item.name : null,
      email: typeof item.email === 'string' ? item.email : null,
    }));
}

function toAttachments(value: unknown): AttachmentMeta[] {
  const parsed = parseJsonColumn<unknown>(value, []);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => ({
      attachmentId: String(item.attachmentId ?? ''),
      filename: String(item.filename ?? 'attachment'),
      mimeType: String(item.mimeType ?? 'application/octet-stream'),
      size: Number(item.size ?? 0),
      inline: Boolean(item.inline),
      contentId: typeof item.contentId === 'string' ? item.contentId : null,
    }))
    .filter((attachment) => attachment.attachmentId);
}

export function rowToThread(row: ThreadRow): ThreadDto {
  const participants = toParticipants(row.participants);
  return {
    id: row.id,
    gmailThreadId: row.gmail_thread_id,
    subject: row.subject,
    snippet: row.snippet,
    participant: {
      name: row.participant_name ?? participants[0]?.name ?? null,
      email: row.participant_email ?? participants[0]?.email ?? null,
    },
    participants,
    lastMessageAt: new Date(row.last_message_at).toISOString(),
    messageCount: Number(row.message_count),
    unreadCount: Number(row.unread_count),
    hasAttachments: Boolean(row.has_attachments),
    category: row.category,
    categorySource: row.category_source,
    categoryReason: row.category_reason,
    updateKind: row.update_kind,
    isArchived: Boolean(row.is_archived),
    isTrashed: Boolean(row.is_trashed),
    isStarred: Boolean(row.is_starred),
    saved: Boolean(row.saved_flag),
  };
}

export const THREAD_COLUMNS = `t.id, t.gmail_thread_id, t.subject, t.snippet, t.participants, t.participant_name,
  t.participant_email, t.last_message_at, t.message_count, t.unread_count, t.has_attachments, t.category,
  t.category_source, t.category_reason, t.update_kind, t.is_archived, t.is_trashed, t.is_starred`;

export interface ListThreadsOptions {
  category?: Category;
  updateKind?: UpdateKind;
  unreadOnly?: boolean;
  includeArchived?: boolean;
  page?: number;
  pageSize?: number;
  savedOnly?: boolean;
  updatesOnly?: boolean;
  starredOnly?: boolean;
  sentOnly?: boolean;
}

export async function listThreads(
  accountId: string,
  userId: string,
  options: ListThreadsOptions,
): Promise<{ items: ThreadDto[]; total: number; page: number; pageSize: number; hasMore: boolean }> {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const where: string[] = ['t.account_id = ?', 't.is_trashed = 0'];
  const params: unknown[] = [accountId];

  if (!options.includeArchived) where.push('t.is_archived = 0');
  if (options.category) {
    where.push('t.category = ?');
    params.push(options.category);
  }
  if (options.updateKind) {
    where.push('t.update_kind = ?');
    params.push(options.updateKind);
  }
  if (options.unreadOnly) where.push('t.unread_count > 0');
  if (options.savedOnly) where.push('s.id IS NOT NULL');
  if (options.updatesOnly) where.push('t.update_kind IS NOT NULL');
  if (options.starredOnly) where.push('t.is_starred = 1');
  if (options.sentOnly) where.push("JSON_CONTAINS(t.labels, JSON_QUOTE('SENT'))");

  const join = options.savedOnly
    ? `JOIN saved_items s ON s.thread_id = t.id AND s.user_id = ?`
    : `LEFT JOIN saved_items s ON s.thread_id = t.id AND s.user_id = ?`;
  const joinParams: unknown[] = [userId];

  const whereSql = where.join(' AND ');
  const rows = await query<ThreadRow>(
    `SELECT ${THREAD_COLUMNS}, s.id AS saved_flag
     FROM mail_threads t ${join}
     WHERE ${whereSql}
     ORDER BY t.last_message_at DESC, t.id DESC
     LIMIT ? OFFSET ?`,
    [...joinParams, ...params, pageSize, offset],
  );

  const countRow = await queryOne<RowDataPacket & { total: number }>(
    `SELECT COUNT(*) AS total FROM mail_threads t ${join} WHERE ${whereSql}`,
    [...joinParams, ...params],
  );

  const total = Number(countRow?.total ?? 0);
  return {
    items: rows.map(rowToThread),
    total,
    page,
    pageSize,
    hasMore: offset + rows.length < total,
  };
}

export async function getUnreadCounts(accountId: string): Promise<Record<Category, { unread: number; total: number }>> {
  const rows = await query<
    RowDataPacket & { category: Category; unread: number; total: number }
  >(
    `SELECT category, SUM(unread_count > 0) AS unread, COUNT(*) AS total
     FROM mail_threads
     WHERE account_id = ? AND is_trashed = 0 AND is_archived = 0
     GROUP BY category`,
    [accountId],
  );

  const result: Record<Category, { unread: number; total: number }> = {
    inbox: { unread: 0, total: 0 },
    auth: { unread: 0, total: 0 },
    channels: { unread: 0, total: 0 },
    github: { unread: 0, total: 0 },
    others: { unread: 0, total: 0 },
  };
  for (const row of rows) {
    result[row.category] = { unread: Number(row.unread ?? 0), total: Number(row.total ?? 0) };
  }
  return result;
}

export async function getThread(
  accountId: string,
  threadId: string,
): Promise<ThreadRow | null> {
  return queryOne<ThreadRow>(
    `SELECT ${THREAD_COLUMNS} FROM mail_threads t WHERE t.id = ? AND t.account_id = ?`,
    [threadId, accountId],
  );
}

export async function getThreadByGmailId(
  accountId: string,
  gmailThreadId: string,
): Promise<ThreadRow | null> {
  return queryOne<ThreadRow>(
    `SELECT ${THREAD_COLUMNS} FROM mail_threads t WHERE t.gmail_thread_id = ? AND t.account_id = ?`,
    [gmailThreadId, accountId],
  );
}

interface CachedContent {
  html: string | null;
  text: string | null;
  attachments: AttachmentMeta[];
  messageIdHeader: string | null;
  references: string[];
  fetchedAt: number;
}

const contentCache = new Map<string, CachedContent>();
const CONTENT_TTL_MS = 5 * 60 * 1000;
const CONTENT_CACHE_MAX = 80;

function cacheGet(key: string): CachedContent | null {
  const cached = contentCache.get(key);
  if (!cached) return null;
  if (Date.now() - cached.fetchedAt > CONTENT_TTL_MS) {
    contentCache.delete(key);
    return null;
  }
  return cached;
}

function cacheSet(key: string, value: CachedContent): void {
  if (contentCache.size >= CONTENT_CACHE_MAX) {
    const oldest = contentCache.keys().next().value;
    if (oldest) contentCache.delete(oldest);
  }
  contentCache.set(key, value);
}

async function loadFullContent(accountId: string, messageId: string): Promise<CachedContent> {
  const key = `${accountId}:${messageId}`;
  const cached = cacheGet(key);
  if (cached) return cached;

  const client = new GmailClient(accountId);
  const message = await client.getMessage(messageId, 'full');
  const content = extractContent(message);
  const entry: CachedContent = {
    html: content.html,
    text: content.text,
    attachments: content.attachments,
    messageIdHeader: findHeader(message.payload?.headers, 'Message-ID'),
    references: (findHeader(message.payload?.headers, 'References') ?? '')
      .split(/\s+/)
      .filter((value) => value.startsWith('<')),
    fetchedAt: Date.now(),
  };
  cacheSet(key, entry);
  return entry;
}

export interface ReaderMessage {
  id: string;
  gmailMessageId: string;
  fromName: string | null;
  fromEmail: string | null;
  to: string[];
  cc: string[];
  subject: string | null;
  date: string;
  isUnread: boolean;
  isStarred: boolean;
  html: string | null;
  text: string | null;
  attachments: AttachmentMeta[];
  hasBlockedImages: boolean;
  bodyError: boolean;
  messageIdHeader: string | null;
  references: string[];
}

export interface ThreadDetail {
  thread: ThreadDto;
  messages: ReaderMessage[];
  truncated: boolean;
}

const MAX_RENDERED_MESSAGES = 30;
const MAX_HTML_CHARS = 500_000;

export async function getThreadDetail(
  accountId: string,
  threadId: string,
  options: { allowRemoteImages: boolean; userId: string },
): Promise<ThreadDetail> {
  const threadRow = await getThread(accountId, threadId);
  if (!threadRow) throw ApiError.notFound('That conversation could not be found.');

  const saved = await queryOne<RowDataPacket & { id: string }>(
    'SELECT id FROM saved_items WHERE thread_id = ? AND user_id = ? LIMIT 1',
    [threadId, options.userId],
  );
  const thread = rowToThread({ ...threadRow, saved_flag: saved ? 1 : undefined });

  const rows = await query<MessageRow>(
    `SELECT id, gmail_message_id, from_name, from_email, to_emails, cc_emails, subject, snippet,
            internal_date, is_unread, is_starred, has_attachments, attachments, label_ids
     FROM mail_messages WHERE thread_id = ? AND account_id = ? ORDER BY internal_date ASC`,
    [threadId, accountId],
  );

  const selected = rows.slice(-MAX_RENDERED_MESSAGES);
  const messages: ReaderMessage[] = [];

  for (const row of selected) {
    let html: string | null = null;
    let text: string | null = null;
    let attachments = toAttachments(row.attachments);
    let bodyError = false;
    let hasBlockedImages = false;
    let messageIdHeader: string | null = null;
    let references: string[] = [];

    try {
      const content = await loadFullContent(accountId, row.gmail_message_id);
      attachments = content.attachments.length > 0 ? content.attachments : attachments;
      messageIdHeader = content.messageIdHeader;
      references = content.references;
      const rawHtml = content.html ?? (content.text ? plainTextToHtml(content.text) : '');
      const sanitized = sanitizeEmailHtml(rawHtml, { blockRemoteImages: !options.allowRemoteImages });
      hasBlockedImages = sanitized.includes('data-mmails-blocked="1"');
      const clipped = sanitized.length > MAX_HTML_CHARS ? `${sanitized.slice(0, MAX_HTML_CHARS)}<p>…</p>` : sanitized;
      html = buildEmailDocument(clipped, { allowRemoteImages: options.allowRemoteImages });
      text = content.text;
    } catch {
      bodyError = true;
    }

    messages.push({
      id: row.id,
      gmailMessageId: row.gmail_message_id,
      fromName: row.from_name,
      fromEmail: row.from_email,
      to: toStringArray(row.to_emails),
      cc: toStringArray(row.cc_emails),
      subject: row.subject,
      date: new Date(row.internal_date).toISOString(),
      isUnread: Boolean(row.is_unread),
      isStarred: Boolean(row.is_starred),
      html,
      text: text ? text.slice(0, MAX_HTML_CHARS) : null,
      attachments,
      hasBlockedImages,
      bodyError,
      messageIdHeader,
      references,
    });
  }

  return { thread, messages, truncated: rows.length > selected.length };
}

async function requireThread(accountId: string, threadId: string): Promise<ThreadRow> {
  const thread = await getThread(accountId, threadId);
  if (!thread) throw ApiError.notFound('That conversation could not be found.');
  return thread;
}

export async function setReadState(accountId: string, threadId: string, unread: boolean): Promise<void> {
  const thread = await requireThread(accountId, threadId);
  const client = new GmailClient(accountId);
  await client.modifyThread(thread.gmail_thread_id, {
    addLabelIds: unread ? ['UNREAD'] : [],
    removeLabelIds: unread ? [] : ['UNREAD'],
  });
  await execute('UPDATE mail_messages SET is_unread = ? WHERE thread_id = ?', [unread ? 1 : 0, threadId]);
  await execute('UPDATE mail_threads SET unread_count = ? WHERE id = ?', [
    unread ? Math.max(1, Number(thread.message_count)) : 0,
    threadId,
  ]);
}

export async function setArchived(accountId: string, threadId: string, archived: boolean): Promise<void> {
  const thread = await requireThread(accountId, threadId);
  const client = new GmailClient(accountId);
  await client.modifyThread(thread.gmail_thread_id, {
    addLabelIds: archived ? [] : ['INBOX'],
    removeLabelIds: archived ? ['INBOX'] : [],
  });
  await execute('UPDATE mail_threads SET is_archived = ? WHERE id = ?', [archived ? 1 : 0, threadId]);
}

export async function setTrashed(accountId: string, threadId: string, trashed: boolean): Promise<void> {
  const thread = await requireThread(accountId, threadId);
  const client = new GmailClient(accountId);
  if (trashed) await client.trashThread(thread.gmail_thread_id);
  else await client.untrashThread(thread.gmail_thread_id);
  await execute('UPDATE mail_threads SET is_trashed = ? WHERE id = ?', [trashed ? 1 : 0, threadId]);
}

export async function setStarred(accountId: string, threadId: string, starred: boolean): Promise<void> {
  const thread = await requireThread(accountId, threadId);
  const client = new GmailClient(accountId);
  await client.modifyThread(thread.gmail_thread_id, {
    addLabelIds: starred ? ['STARRED'] : [],
    removeLabelIds: starred ? [] : ['STARRED'],
  });
  await execute('UPDATE mail_messages SET is_starred = ? WHERE thread_id = ?', [starred ? 1 : 0, threadId]);
  await execute('UPDATE mail_threads SET is_starred = ? WHERE id = ?', [starred ? 1 : 0, threadId]);
}

export async function downloadAttachment(
  accountId: string,
  threadId: string,
  gmailMessageId: string,
  attachmentId: string,
): Promise<{ buffer: Buffer; filename: string; mimeType: string }> {
  const message = await queryOne<RowDataPacket & { id: string }>(
    'SELECT id FROM mail_messages WHERE account_id = ? AND thread_id = ? AND gmail_message_id = ?',
    [accountId, threadId, gmailMessageId],
  );
  if (!message) throw ApiError.notFound('That attachment is not part of this conversation.');

  const content = await loadFullContent(accountId, gmailMessageId);
  const meta = content.attachments.find((attachment) => attachment.attachmentId === attachmentId);
  if (!meta) throw ApiError.notFound('That attachment is no longer available.');
  if (meta.size > config.attachments.maxBytes) {
    throw new ApiError(413, 'attachment_invalid', 'This attachment is too large to download through Mmails.');
  }

  const client = new GmailClient(accountId);
  const buffer = await client.getAttachment(gmailMessageId, attachmentId);
  if (buffer.length > config.attachments.maxBytes) {
    throw new ApiError(413, 'attachment_invalid', 'This attachment is too large to download through Mmails.');
  }

  return {
    buffer,
    filename: sanitizeFilename(meta.filename),
    mimeType: meta.mimeType || 'application/octet-stream',
  };
}

export async function toggleSaved(
  accountId: string,
  userId: string,
  threadId: string,
): Promise<{ saved: boolean }> {
  const thread = await requireThread(accountId, threadId);
  const latest = await queryOne<RowDataPacket & { gmail_message_id: string; gmail_thread_id: string }>(
    `SELECT gmail_message_id, gmail_thread_id FROM mail_messages WHERE thread_id = ? ORDER BY internal_date DESC LIMIT 1`,
    [threadId],
  );
  if (!latest) throw ApiError.notFound('That conversation has no messages yet.');

  const existing = await queryOne<RowDataPacket & { id: string }>(
    'SELECT id FROM saved_items WHERE account_id = ? AND gmail_message_id = ?',
    [accountId, latest.gmail_message_id],
  );

  if (existing) {
    await execute('DELETE FROM saved_items WHERE id = ?', [existing.id]);
    return { saved: false };
  }

  await execute(
    `INSERT INTO saved_items (id, user_id, account_id, gmail_message_id, gmail_thread_id, thread_id)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE thread_id = VALUES(thread_id)`,
    [
      crypto.randomUUID(),
      userId,
      accountId,
      latest.gmail_message_id,
      thread.gmail_thread_id,
      threadId,
    ],
  );
  return { saved: true };
}
