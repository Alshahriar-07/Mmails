import type { RowDataPacket } from 'mysql2';
import { query } from '../db/pool';
import { ApiError } from '../lib/errors';
import type { Category } from '../lib/types';
import { GmailClient } from './gmail/client';
import { importMessageIds } from './sync';
import { THREAD_COLUMNS, rowToThread, type ThreadDto } from './messages';

export interface SearchInput {
  q?: string;
  sender?: string;
  category?: Category;
  unreadOnly?: boolean;
  hasAttachment?: boolean;
  after?: string;
  before?: string;
  pageToken?: string;
}

export interface SearchResult {
  items: ThreadDto[];
  nextPageToken: string | null;
  gmailEstimate: number | null;
  query: string;
}

function formatGmailDate(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCFullYear()}/${String(date.getUTCMonth() + 1).padStart(2, '0')}/${String(
    date.getUTCDate(),
  ).padStart(2, '0')}`;
}

export function buildGmailQuery(input: SearchInput): string {
  const parts: string[] = [];
  if (input.q?.trim()) parts.push(input.q.trim().slice(0, 500));
  if (input.sender?.trim()) parts.push(`from:(${input.sender.trim().replace(/[()"]/g, '').slice(0, 320)})`);
  if (input.unreadOnly) parts.push('is:unread');
  if (input.hasAttachment) parts.push('has:attachment');
  if (input.after) {
    const formatted = formatGmailDate(input.after);
    if (!formatted) throw ApiError.badRequest('“After” must be a valid date (YYYY-MM-DD).');
    parts.push(`after:${formatted}`);
  }
  if (input.before) {
    const formatted = formatGmailDate(input.before);
    if (!formatted) throw ApiError.badRequest('“Before” must be a valid date (YYYY-MM-DD).');
    parts.push(`before:${formatted}`);
  }
  parts.push('-in:chats');
  return parts.join(' ');
}

export async function searchMessages(
  accountId: string,
  userId: string,
  input: SearchInput,
): Promise<SearchResult> {
  const gmailQuery = buildGmailQuery(input);
  if (!input.q?.trim() && !input.sender?.trim() && !input.unreadOnly && !input.hasAttachment && !input.after && !input.before) {
    throw ApiError.badRequest('Enter a search term or choose a filter.');
  }

  const client = new GmailClient(accountId);
  const list = await client.listMessages({ q: gmailQuery, maxResults: 50, pageToken: input.pageToken });

  const ids = (list.messages ?? []).map((message) => message.id);
  if (ids.length === 0) {
    return { items: [], nextPageToken: null, gmailEstimate: list.resultSizeEstimate ?? 0, query: gmailQuery };
  }

  await importMessageIds(accountId, ids);

  const where = ['t.account_id = ?', 't.is_trashed = 0', 't.gmail_thread_id IN (?)'];
  const params: unknown[] = [accountId, (list.messages ?? []).map((message) => message.threadId)];

  if (input.category) {
    where.push('t.category = ?');
    params.push(input.category);
  }
  if (input.unreadOnly) where.push('t.unread_count > 0');
  if (input.hasAttachment) where.push('t.has_attachments = 1');

  const rows = await query<RowDataPacket & Record<string, unknown>>(
    `SELECT ${THREAD_COLUMNS}, s.id AS saved_flag
     FROM mail_threads t
     LEFT JOIN saved_items s ON s.thread_id = t.id AND s.user_id = ?
     WHERE ${where.join(' AND ')}
     ORDER BY t.last_message_at DESC LIMIT 50`,
    [userId, ...params],
  );

  return {
    items: rows.map((row) => rowToThread(row as never)),
    nextPageToken: list.nextPageToken ?? null,
    gmailEstimate: list.resultSizeEstimate ?? null,
    query: gmailQuery,
  };
}
