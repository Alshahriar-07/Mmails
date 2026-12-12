import crypto from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import { config } from '../config/env';
import { execute, query, queryOne } from '../db/pool';
import { mapWithConcurrency } from '../lib/concurrency';
import { ApiError } from '../lib/errors';
import { logger } from '../lib/logger';
import type { Category, MessageMetadata, RuleRow, UpdateKind } from '../lib/types';
import { classifyMessage, manualReason } from './classify';
import { loadRules, type OverrideRow } from './category-service';
import { GmailApiError, GmailClient, toApiError } from './gmail/client';
import { toMessageMetadata } from './gmail/parse';

const INITIAL_QUERY = 'newer_than:30d';
const INITIAL_PAGE_SIZE = 100;
const INITIAL_PAGES_PER_RUN = 5;
const FETCH_CONCURRENCY = 5;
const HISTORY_MAX_PAGES = 20;
const OLDER_QUERY = 'older_than:30d';
const OLDER_PAGE_SIZE = 40;

export type SyncMode = 'auto' | 'initial' | 'incremental' | 'older';

export interface SyncResult {
  mode: 'initial' | 'incremental' | 'older' | 'noop';
  fetched: number;
  stored: number;
  initialCompleted: boolean;
  hasMore: boolean;
  historyId: string | null;
  warnings: string[];
}

export interface SyncStateRow extends RowDataPacket {
  account_id: string;
  history_id: string | null;
  initial_sync_completed_at: Date | null;
  last_sync_started_at: Date | null;
  last_sync_completed_at: Date | null;
  last_sync_error: string | null;
  sync_status: 'idle' | 'syncing' | 'error' | 'needs_reauth';
  initial_page_token: string | null;
  oldest_message_at: Date | null;
  oldest_page_token: string | null;
  older_sync_exhausted: number;
  last_polled_at: Date | null;
}

interface AccountRow extends RowDataPacket {
  id: string;
  email: string;
  google_sub: string;
  status: string;
  sync_enabled: number;
}

const locks = new Map<string, Promise<SyncResult>>();

async function ensureState(accountId: string): Promise<SyncStateRow> {
  await execute('INSERT IGNORE INTO sync_states (account_id) VALUES (?)', [accountId]);
  const state = await queryOne<SyncStateRow>('SELECT * FROM sync_states WHERE account_id = ?', [accountId]);
  if (!state) throw new ApiError(500, 'internal_error', 'Could not initialise sync state.');
  return state;
}

async function loadAccount(accountId: string): Promise<AccountRow> {
  const account = await queryOne<AccountRow>(
    'SELECT id, email, google_sub, status, sync_enabled FROM mail_accounts WHERE id = ?',
    [accountId],
  );
  if (!account) throw ApiError.notFound('Gmail account not found.');
  if (account.status === 'needs_reauth') {
    throw new ApiError(401, 'needs_reauth', 'Gmail access expired. Reconnect your account to continue.');
  }
  return account;
}

async function loadOverrides(accountId: string): Promise<{ thread: Map<string, OverrideRow>; message: Map<string, OverrideRow> }> {
  const rows = await query<OverrideRow & { gmail_thread_id: string }>(
    `SELECT o.id, o.account_id, o.thread_id, o.scope_message_id, o.category, o.previous_category,
            o.reason, o.rule_id, o.created_at, t.gmail_thread_id
     FROM message_category_overrides o
     JOIN mail_threads t ON t.id = o.thread_id
     WHERE o.account_id = ?`,
    [accountId],
  );
  const thread = new Map<string, OverrideRow>();
  const message = new Map<string, OverrideRow>();
  for (const row of rows) {
    // Incoming Gmail metadata is keyed by Gmail's thread id, not our local UUID.
    if (row.scope_message_id) message.set(`${row.gmail_thread_id}:${row.scope_message_id}`, row);
    else thread.set(row.gmail_thread_id, row);
  }
  return { thread, message };
}

function parseLabels(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
    } catch {
      return [];
    }
  }
  return [];
}

async function refreshThread(threadId: string): Promise<void> {
  const aggregate = await queryOne<
    RowDataPacket & {
      messageCount: number;
      unreadCount: number;
      lastMessageAt: Date | null;
      hasAttachments: number;
      starred: number;
    }
  >(
    `SELECT COUNT(*) AS messageCount, SUM(is_unread) AS unreadCount, MAX(internal_date) AS lastMessageAt,
            MAX(has_attachments) AS hasAttachments, MAX(is_starred) AS starred
     FROM mail_messages WHERE thread_id = ?`,
    [threadId],
  );

  if (!aggregate || Number(aggregate.messageCount) === 0) {
    await execute('DELETE FROM mail_threads WHERE id = ?', [threadId]);
    return;
  }

  const latest = await queryOne<
    RowDataPacket & {
      gmail_message_id: string;
      from_name: string | null;
      from_email: string | null;
      subject: string | null;
      snippet: string | null;
      label_ids: unknown;
      category: Category;
      category_source: string;
      category_reason: string | null;
      update_kind: UpdateKind | null;
      internal_date: Date;
    }
  >(
    `SELECT gmail_message_id, from_name, from_email, subject, snippet, label_ids, category, category_source,
            category_reason, update_kind, internal_date
     FROM mail_messages WHERE thread_id = ? ORDER BY internal_date DESC LIMIT 1`,
    [threadId],
  );

  const participants = await query<RowDataPacket & { from_name: string | null; from_email: string | null }>(
    `SELECT from_name, from_email FROM mail_messages WHERE thread_id = ?
     ORDER BY internal_date DESC LIMIT 20`,
    [threadId],
  );
  const seen = new Set<string>();
  const list: Array<{ name: string | null; email: string | null }> = [];
  for (const participant of participants) {
    const key = (participant.from_email ?? participant.from_name ?? '').toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push({ name: participant.from_name, email: participant.from_email });
    if (list.length >= 8) break;
  }

  const labels = parseLabels(latest?.label_ids);
  const isArchived = labels.length > 0 && !labels.includes('INBOX') ? 1 : 0;
  const isTrashed = labels.includes('TRASH') ? 1 : 0;

  const override = await queryOne<RowDataPacket & { category: Category; reason: string | null }>(
    `SELECT category, reason FROM message_category_overrides
     WHERE thread_id = ? AND scope_message_id = '' LIMIT 1`,
    [threadId],
  );

  await execute(
    `UPDATE mail_threads SET
       subject = ?, snippet = ?, participants = ?, participant_name = ?, participant_email = ?,
       last_message_at = ?, message_count = ?, unread_count = ?, has_attachments = ?, is_starred = ?,
       category = ?, category_source = ?, category_reason = ?, update_kind = ?,
       is_archived = ?, is_trashed = ?, labels = ?
     WHERE id = ?`,
    [
      latest?.subject ?? null,
      latest?.snippet ?? null,
      JSON.stringify(list),
      latest?.from_name ?? null,
      latest?.from_email ?? null,
      aggregate.lastMessageAt ?? new Date(),
      Number(aggregate.messageCount),
      Number(aggregate.unreadCount ?? 0),
      Number(aggregate.hasAttachments ?? 0) ? 1 : 0,
      Number(aggregate.starred ?? 0) ? 1 : 0,
      override?.category ?? latest?.category ?? 'inbox',
      override ? 'manual' : latest?.category_source ?? 'default',
      override ? override.reason ?? manualReason(override.category) : latest?.category_reason ?? null,
      latest?.update_kind ?? null,
      isArchived,
      isTrashed,
      JSON.stringify(labels),
      threadId,
    ],
  );
}

async function persistMessage(
  account: AccountRow,
  metadata: MessageMetadata,
  rules: RuleRow[],
  overrides: { thread: Map<string, OverrideRow>; message: Map<string, OverrideRow> },
): Promise<boolean> {
  const threadOverride = overrides.thread.get(metadata.gmailThreadId);
  const messageOverride = overrides.message.get(`${metadata.gmailThreadId}:${metadata.gmailMessageId}`);

  const classification =
    threadOverride || messageOverride
      ? {
          category: (threadOverride ?? messageOverride)!.category,
          source: 'manual' as const,
          reason: manualReason((threadOverride ?? messageOverride)!.category),
          matchedRuleId: null,
          updateKind: null,
          securitySensitive: false,
        }
      : classifyMessage(
          {
            accountEmail: account.email,
            fromEmail: metadata.fromEmail,
            fromName: metadata.fromName,
            subject: metadata.subject,
            snippet: metadata.snippet,
            labelIds: metadata.labelIds,
            headers: metadata.headers,
            hasAttachments: metadata.hasAttachments,
            toEmails: metadata.toEmails,
          } as never,
          rules,
        );

  await execute(
    `INSERT INTO mail_threads (id, account_id, gmail_thread_id, last_message_at)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE last_message_at = GREATEST(last_message_at, VALUES(last_message_at))`,
    [crypto.randomUUID(), account.id, metadata.gmailThreadId, metadata.internalDate],
  );

  const threadRow = await queryOne<RowDataPacket & { id: string }>(
    'SELECT id FROM mail_threads WHERE account_id = ? AND gmail_thread_id = ?',
    [account.id, metadata.gmailThreadId],
  );
  if (!threadRow) return false;

  const existing = await queryOne<RowDataPacket & { id: string }>(
    'SELECT id FROM mail_messages WHERE account_id = ? AND gmail_message_id = ?',
    [account.id, metadata.gmailMessageId],
  );

  if (existing) {
    // Preserve manual corrections when a message is re-synced.
    await execute(
      `UPDATE mail_messages SET
         thread_id = ?, gmail_thread_id = ?, from_name = ?, from_email = ?, to_emails = ?, cc_emails = ?,
         subject = ?, snippet = ?, internal_date = ?, label_ids = ?, is_unread = ?, has_attachments = ?,
         attachments = ?, size_estimate = ?, is_starred = ?,
         category = IF(category_source = 'manual', category, ?),
         category_source = IF(category_source = 'manual', category_source, ?),
         category_reason = IF(category_source = 'manual', category_reason, ?),
         update_kind = ?
       WHERE account_id = ? AND gmail_message_id = ?`,
      [
        threadRow.id,
        metadata.gmailThreadId,
        metadata.fromName,
        metadata.fromEmail,
        JSON.stringify(metadata.toEmails),
        JSON.stringify(metadata.ccEmails),
        metadata.subject,
        metadata.snippet,
        metadata.internalDate,
        JSON.stringify(metadata.labelIds),
        metadata.isUnread ? 1 : 0,
        metadata.hasAttachments ? 1 : 0,
        JSON.stringify(metadata.attachments),
        metadata.sizeEstimate,
        metadata.isStarred ? 1 : 0,
        classification.category,
        classification.source,
        classification.reason,
        classification.updateKind,
        account.id,
        metadata.gmailMessageId,
      ],
    );
  } else {
    await execute(
      `INSERT INTO mail_messages
        (id, account_id, thread_id, gmail_message_id, gmail_thread_id, from_name, from_email, to_emails, cc_emails,
         subject, snippet, internal_date, label_ids, is_unread, has_attachments, attachments, size_estimate,
         category, category_source, category_reason, update_kind, is_starred)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        account.id,
        threadRow.id,
        metadata.gmailMessageId,
        metadata.gmailThreadId,
        metadata.fromName,
        metadata.fromEmail,
        JSON.stringify(metadata.toEmails),
        JSON.stringify(metadata.ccEmails),
        metadata.subject,
        metadata.snippet,
        metadata.internalDate,
        JSON.stringify(metadata.labelIds),
        metadata.isUnread ? 1 : 0,
        metadata.hasAttachments ? 1 : 0,
        JSON.stringify(metadata.attachments),
        metadata.sizeEstimate,
        classification.category,
        classification.source,
        classification.reason,
        classification.updateKind,
        metadata.isStarred ? 1 : 0,
      ],
    );
  }

  await refreshThread(threadRow.id);
  return true;
}

async function fetchMessages(
  client: GmailClient,
  account: AccountRow,
  ids: string[],
  rules: RuleRow[],
  overrides: { thread: Map<string, OverrideRow>; message: Map<string, OverrideRow> },
): Promise<{ fetched: number; stored: number; warnings: string[] }> {
  const unique = Array.from(new Set(ids));
  let stored = 0;
  const warnings: string[] = [];

  await mapWithConcurrency(unique, FETCH_CONCURRENCY, async (id) => {
    try {
      // Full format gives reliable attachment metadata; bodies are parsed but never stored.
      const message = await client.getMessage(id, 'full');
      const metadata = toMessageMetadata(message);
      const ok = await persistMessage(account, metadata, rules, overrides);
      if (ok) stored += 1;
    } catch (error) {
      if (error instanceof GmailApiError && (error.status === 404 || error.status === 400)) {
        warnings.push('A message disappeared from Gmail before it could be synced.');
        return;
      }
      throw error;
    }
  });

  return { fetched: unique.length, stored, warnings };
}

async function markError(accountId: string, message: string, needsReauth = false): Promise<void> {
  await execute(
    `UPDATE sync_states SET sync_status = ?, last_sync_error = ?, last_sync_completed_at = NOW(3)
     WHERE account_id = ?`,
    [needsReauth ? 'needs_reauth' : 'error', message.slice(0, 500), accountId],
  );
  if (needsReauth) {
    await execute(`UPDATE mail_accounts SET status = 'needs_reauth' WHERE id = ?`, [accountId]);
  }
}

async function initialSync(account: AccountRow, client: GmailClient, state: SyncStateRow): Promise<SyncResult> {
  const rules = await loadRules(account.id);
  const overrides = await loadOverrides(account.id);

  const profile = await client.getProfile();
  await execute(
    `UPDATE mail_accounts SET email = ? WHERE id = ? AND email <> ?`,
    [profile.emailAddress, account.id, profile.emailAddress],
  );
  if (!state.history_id) {
    await execute('UPDATE sync_states SET history_id = ? WHERE account_id = ?', [profile.historyId, account.id]);
  }

  let pageToken: string | undefined = state.initial_page_token ?? undefined;
  let pages = 0;
  let fetched = 0;
  let stored = 0;
  const warnings: string[] = [];

  while (pages < INITIAL_PAGES_PER_RUN) {
    const list = await client.listMessages({
      q: INITIAL_QUERY,
      pageToken,
      maxResults: INITIAL_PAGE_SIZE,
    });
    const ids = (list.messages ?? []).map((message) => message.id);
    if (ids.length > 0) {
      const result = await fetchMessages(client, account, ids, rules, overrides);
      fetched += result.fetched;
      stored += result.stored;
      warnings.push(...result.warnings);
    }
    pages += 1;
    pageToken = list.nextPageToken;
    if (!pageToken) break;
  }

  const hasMore = Boolean(pageToken);
  const oldest = await queryOne<RowDataPacket & { oldest: Date | null }>(
    'SELECT MIN(internal_date) AS oldest FROM mail_messages WHERE account_id = ?',
    [account.id],
  );

  if (hasMore) {
    await execute(
      `UPDATE sync_states SET initial_page_token = ?, sync_status = 'syncing', last_sync_error = NULL,
         last_sync_started_at = NOW(3), oldest_message_at = ? WHERE account_id = ?`,
      [pageToken ?? null, oldest?.oldest ?? null, account.id],
    );
  } else {
    await execute(
      `UPDATE sync_states SET initial_page_token = NULL, initial_sync_completed_at = NOW(3),
         last_sync_started_at = NOW(3), last_sync_completed_at = NOW(3), last_sync_error = NULL,
         sync_status = 'idle', oldest_message_at = ?, last_polled_at = NOW(3) WHERE account_id = ?`,
      [oldest?.oldest ?? null, account.id],
    );
  }

  return {
    mode: 'initial',
    fetched,
    stored,
    initialCompleted: !hasMore,
    hasMore,
    historyId: profile.historyId,
    warnings,
  };
}

async function fullResync(account: AccountRow, client: GmailClient, reason: string): Promise<SyncResult> {
  logger.warn('gmail_history_expired', { accountId: account.id, reason });
  await execute(
    `UPDATE sync_states SET history_id = NULL, initial_sync_completed_at = NULL, initial_page_token = NULL,
       older_sync_exhausted = 0, oldest_page_token = NULL WHERE account_id = ?`,
    [account.id],
  );
  const state = await ensureState(account.id);
  return initialSync(account, client, state);
}

async function incrementalSync(account: AccountRow, client: GmailClient, state: SyncStateRow): Promise<SyncResult> {
  if (!state.history_id) {
    return fullResync(account, client, 'missing_history_id');
  }

  const startHistoryId = state.history_id;
  const touched = new Set<string>();
  const deleted = new Set<string>();
  let pageToken: string | undefined;
  let latestHistoryId = startHistoryId;
  let pages = 0;

  try {
    do {
      const history = await client.listHistory({
        startHistoryId,
        pageToken,
        maxResults: 100,
      });
      for (const record of history.history ?? []) {
        for (const item of record.messages ?? []) touched.add(item.id);
        for (const item of record.messagesAdded ?? []) if (item.message) touched.add(item.message.id);
        for (const item of record.labelsAdded ?? []) if (item.message) touched.add(item.message.id);
        for (const item of record.labelsRemoved ?? []) if (item.message) touched.add(item.message.id);
        for (const item of record.messagesDeleted ?? []) if (item.message) deleted.add(item.message.id);
      }
      if (history.historyId) latestHistoryId = history.historyId;
      pageToken = history.nextPageToken;
      pages += 1;
    } while (pageToken && pages < HISTORY_MAX_PAGES);
  } catch (error) {
    if (error instanceof GmailApiError && error.isHistoryExpired) {
      return fullResync(account, client, 'history_404');
    }
    throw error;
  }

  if (pageToken) {
    // Safety valve: do not advance the cursor when not every history page was read.
    throw new ApiError(
      503,
      'gmail_unavailable',
      'Gmail history is very large. Mmails will continue processing on the next sync.',
      { retryable: true },
    );
  }

  for (const id of deleted) touched.delete(id);

  const rules = await loadRules(account.id);
  const overrides = await loadOverrides(account.id);

  if (deleted.size > 0) {
    const ids = Array.from(deleted);
    const affected = await query<RowDataPacket & { thread_id: string }>(
      `SELECT DISTINCT thread_id FROM mail_messages WHERE account_id = ? AND gmail_message_id IN (?)`,
      [account.id, ids],
    );
    for (const chunkStart of Array.from({ length: Math.ceil(ids.length / 200) }, (_, i) => i * 200)) {
      const slice = ids.slice(chunkStart, chunkStart + 200);
      if (slice.length === 0) continue;
      await query('DELETE FROM mail_messages WHERE account_id = ? AND gmail_message_id IN (?)', [
        account.id,
        slice,
      ]);
    }
    for (const row of affected) await refreshThread(row.thread_id);
  }

  const result = await fetchMessages(client, account, Array.from(touched), rules, overrides);

  // Cursor advances only after every page and every message has been processed.
  await execute(
    `UPDATE sync_states SET history_id = ?, sync_status = 'idle', last_sync_completed_at = NOW(3),
       last_sync_started_at = NOW(3), last_sync_error = NULL, last_polled_at = NOW(3)
     WHERE account_id = ?`,
    [latestHistoryId, account.id],
  );

  return {
    mode: 'incremental',
    fetched: result.fetched,
    stored: result.stored,
    initialCompleted: true,
    hasMore: false,
    historyId: latestHistoryId,
    warnings: result.warnings,
  };
}

async function loadOlder(account: AccountRow, client: GmailClient, state: SyncStateRow): Promise<SyncResult> {
  if (state.older_sync_exhausted) {
    return {
      mode: 'older',
      fetched: 0,
      stored: 0,
      initialCompleted: true,
      hasMore: false,
      historyId: state.history_id,
      warnings: [],
    };
  }

  const list = await client.listMessages({
    q: OLDER_QUERY,
    pageToken: state.oldest_page_token ?? undefined,
    maxResults: OLDER_PAGE_SIZE,
  });

  const ids = (list.messages ?? []).map((message) => message.id);
  const rules = await loadRules(account.id);
  const overrides = await loadOverrides(account.id);
  const result = ids.length > 0 ? await fetchMessages(client, account, ids, rules, overrides) : { fetched: 0, stored: 0, warnings: [] };

  const oldest = await queryOne<RowDataPacket & { oldest: Date | null }>(
    'SELECT MIN(internal_date) AS oldest FROM mail_messages WHERE account_id = ?',
    [account.id],
  );

  const exhausted = !list.nextPageToken;
  await execute(
    `UPDATE sync_states SET oldest_page_token = ?, oldest_message_at = ?, older_sync_exhausted = ?,
       last_sync_completed_at = NOW(3), sync_status = 'idle', last_sync_error = NULL
     WHERE account_id = ?`,
    [list.nextPageToken ?? null, oldest?.oldest ?? null, exhausted ? 1 : 0, account.id],
  );

  return {
    mode: 'older',
    fetched: result.fetched,
    stored: result.stored,
    initialCompleted: true,
    hasMore: !exhausted,
    historyId: state.history_id,
    warnings: result.warnings,
  };
}

async function performSync(accountId: string, mode: SyncMode): Promise<SyncResult> {
  const account = await loadAccount(accountId);
  const state = await ensureState(accountId);
  const client = new GmailClient(accountId);

  try {
    if (mode === 'older') {
      return await loadOlder(account, client, state);
    }

    if (mode === 'initial' || (!state.initial_sync_completed_at && mode !== 'incremental')) {
      await execute(
        `UPDATE sync_states SET sync_status = 'syncing', last_sync_started_at = NOW(3), last_sync_error = NULL
         WHERE account_id = ?`,
        [accountId],
      );
      return await initialSync(account, client, state);
    }

    await execute('UPDATE sync_states SET last_sync_started_at = NOW(3) WHERE account_id = ?', [accountId]);
    return await incrementalSync(account, client, state);
  } catch (error) {
    const apiError = toApiError(error);
    await markError(accountId, apiError.message, apiError.code === 'needs_reauth');
    throw apiError;
  }
}

/** Serialises sync per account: concurrent callers share one run. */
export async function syncAccount(accountId: string, mode: SyncMode = 'auto'): Promise<SyncResult> {
  const existing = locks.get(accountId);
  if (existing) return existing;

  const run = performSync(accountId, mode).finally(() => locks.delete(accountId));
  locks.set(accountId, run);
  return run;
}

export async function importMessageIds(accountId: string, ids: string[]): Promise<{ stored: number }> {
  if (ids.length === 0) return { stored: 0 };
  const account = await loadAccount(accountId);
  const rules = await loadRules(accountId);
  const overrides = await loadOverrides(accountId);
  const client = new GmailClient(accountId);
  const result = await fetchMessages(client, account, ids, rules, overrides);
  return { stored: result.stored };
}

/** Records a successfully sent message immediately, without waiting for a sync. */
export async function recordOutgoingMessage(accountId: string, metadata: MessageMetadata): Promise<void> {
  const account = await loadAccount(accountId);
  const rules = await loadRules(accountId);
  await persistMessage(account, metadata, rules, {
    thread: new Map(),
    message: new Map(),
  });
}

export async function getSyncState(accountId: string): Promise<SyncStateRow | null> {
  return queryOne<SyncStateRow>('SELECT * FROM sync_states WHERE account_id = ?', [accountId]);
}

export async function isSyncing(accountId: string): Promise<boolean> {
  return locks.has(accountId);
}

/** Continues an interrupted initial sync (used by the poller and “Sync now”). */
export async function continuePendingSync(accountId: string): Promise<SyncResult | null> {
  const state = await getSyncState(accountId);
  if (!state) return null;
  if (state.initial_sync_completed_at) return null;
  // Restarting or continuing an interrupted initial sync is idempotent.
  return syncAccount(accountId, 'initial');
}

export function syncIntervalMs(): number {
  return config.gmail.pollIntervalMs;
}
