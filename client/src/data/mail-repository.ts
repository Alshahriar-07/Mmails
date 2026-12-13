/**
 * Platform-neutral mail repository.
 *
 * The UI calls this module, never the transport. On the web the transport is
 * the same-origin `/api`; on Android it is the bundled loopback server. Both
 * paths read through an IndexedDB cache and queue mailbox changes made while
 * offline.
 *
 * Local state is a cache, not a source of truth: Gmail remains authoritative
 * for messages. Queued actions are replayed in order and never dropped
 * silently. A failed replay stays in the outbox with an error for the user.
 */

import {
  api,
  ApiRequestError,
  type Category,
  type ComposePayload,
  type ThreadDetail,
  type ThreadListResponse,
  type UpdateKind,
} from '../lib/api';
import {
  clearAccountCache,
  enqueueMailboxAction,
  enqueueSend,
  listOutbox,
  listSignature,
  markOutboxEntry,
  patchCachedThread,
  pruneThreadPages,
  readThreadDetail,
  readThreadPage,
  removeOutboxEntry,
  saveLocalDraft,
  saveThreadDetail,
  saveThreadPage,
  type LocalDraft,
} from './local-store';
import { isOnline } from './platform';
import type { MailboxOperation, OutboxEntry } from './contracts';

export type LoadSource = 'network' | 'cache';

export interface ThreadQuery {
  category?: Category;
  updateKind?: UpdateKind;
  unreadOnly?: boolean;
  includeArchived?: boolean;
  starredOnly?: boolean;
  sentOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface ThreadListResult extends ThreadListResponse {
  source: LoadSource;
  cachedAt: string | null;
}

export interface ThreadResult {
  detail: ThreadDetail;
  source: LoadSource;
}

export interface QueueResult {
  queued: boolean;
  entryId: string | null;
}

export interface FlushResult {
  sent: number;
  failed: number;
  remaining: number;
}

function isNetworkFailure(error: unknown): boolean {
  return error instanceof ApiRequestError && (error.status === 0 || error.status >= 500 || error.status === 429);
}

function queryParams(query: ThreadQuery): Record<string, string | number | boolean | undefined> {
  return {
    category: query.category,
    updateKind: query.updateKind,
    unread: query.unreadOnly ? 'true' : undefined,
    archived: query.includeArchived ? 'true' : undefined,
    starred: query.starredOnly ? 'true' : undefined,
    sent: query.sentOnly ? 'true' : undefined,
    page: query.page ?? 1,
    pageSize: query.pageSize,
  };
}

export async function listThreads(accountId: string, query: ThreadQuery): Promise<ThreadListResult> {
  const page = query.page ?? 1;
  const signature = listSignature(queryParams(query));
  try {
    const response = await api.messages.list({
      category: query.category,
      updateKind: query.updateKind,
      unreadOnly: query.unreadOnly,
      includeArchived: query.includeArchived,
      starredOnly: query.starredOnly,
      sentOnly: query.sentOnly,
      page,
      pageSize: query.pageSize,
    });
    await saveThreadPage({
      key: `${accountId}:${signature}:${page}`,
      accountId,
      signature,
      savedAt: new Date().toISOString(),
      page: response.page,
      pageSize: response.pageSize,
      total: response.total,
      hasMore: response.hasMore,
      items: response.items,
    });
    void pruneThreadPages(accountId).catch(() => undefined);
    return { ...response, source: 'network', cachedAt: null };
  } catch (error) {
    const cached = await readThreadPage(accountId, signature, page).catch(() => null);
    if (!cached) throw error;
    return {
      items: cached.items,
      total: cached.total,
      page: cached.page,
      pageSize: cached.pageSize,
      hasMore: cached.hasMore,
      source: 'cache',
      cachedAt: cached.savedAt,
    };
  }
}

export async function getThread(
  accountId: string,
  threadId: string,
  allowImages = false,
): Promise<ThreadResult> {
  try {
    const detail = await api.messages.get(threadId, allowImages);
    await saveThreadDetail(accountId, detail).catch(() => undefined);
    return { detail, source: 'network' };
  } catch (error) {
    const cached = await readThreadDetail(accountId, threadId).catch(() => null);
    if (!cached) throw error;
    return { detail: cached, source: 'cache' };
  }
}

const OPTIMISTIC_PATCH: Record<MailboxOperation, (value: boolean) => Record<string, unknown>> = {
  read: (unread) => ({ unreadCount: unread ? 1 : 0 }),
  star: (starred) => ({ isStarred: starred }),
  archive: (archived) => ({ isArchived: archived }),
  trash: () => ({ isTrashed: true }),
  untrash: () => ({ isTrashed: false }),
};

const ACTION_LABEL: Record<MailboxOperation, string> = {
  read: 'read state',
  star: 'star',
  archive: 'archive',
  trash: 'trash',
  untrash: 'restore',
};

async function applyRemoteAction(op: MailboxOperation, threadId: string, value: boolean): Promise<void> {
  switch (op) {
    case 'read':
      await api.messages.read(threadId, value);
      return;
    case 'star':
      await api.messages.star(threadId, value);
      return;
    case 'archive':
      await api.messages.archive(threadId, value);
      return;
    case 'trash':
      await api.messages.trash(threadId);
      return;
    case 'untrash':
      await api.messages.untrash(threadId);
      return;
  }
}

/**
 * Change a mailbox flag. When the network is unavailable the change is applied
 * to the local cache immediately and queued for replay, so the interface never
 * blocks on connectivity.
 */
export async function setMailboxFlag(
  accountId: string,
  op: MailboxOperation,
  threadId: string,
  value: boolean,
): Promise<QueueResult> {
  await patchCachedThread(accountId, threadId, OPTIMISTIC_PATCH[op](value)).catch(() => undefined);

  if (isOnline()) {
    try {
      await applyRemoteAction(op, threadId, value);
      return { queued: false, entryId: null };
    } catch (error) {
      if (!isNetworkFailure(error)) {
        // A rejected action is a real failure; surface it instead of queueing.
        throw error;
      }
    }
  }

  const entry = await enqueueMailboxAction(accountId, op, threadId, value);
  return { queued: true, entryId: entry.id };
}

export async function queueSend(
  accountId: string,
  payload: ComposePayload,
  idempotencyKey: string,
  draftId: string | null,
): Promise<QueueResult> {
  const entry = await enqueueSend(accountId, payload, idempotencyKey, draftId);
  return { queued: true, entryId: entry.id };
}

/** Write the draft locally first, then try Gmail. Offline edits are never lost. */
export async function saveDraft(
  accountId: string,
  payload: ComposePayload,
  draftId: string | null,
): Promise<{ draft: LocalDraft; synced: boolean }> {
  const local = await saveLocalDraft(accountId, payload, draftId);
  if (!isOnline()) return { draft: local, synced: false };
  try {
    const response = await api.drafts.save({ ...payload, draftId: local.serverDraftId });
    const synced = await saveLocalDraft(accountId, payload, response.draftId);
    return { draft: { ...synced, savedAt: response.savedAt }, synced: true };
  } catch {
    return { draft: local, synced: false };
  }
}

async function replay(entry: OutboxEntry): Promise<void> {
  if (entry.op === 'send') {
    await api.send({ ...entry.payload, idempotencyKey: entry.idempotencyKey, draftId: entry.draftId });
    return;
  }
  if (entry.op === 'draft') {
    await api.drafts.save({ ...entry.payload, draftId: entry.draftId });
    return;
  }
  await applyRemoteAction(entry.op, entry.threadId, entry.value);
}

/**
 * Replay queued actions in creation order. A newer action for the same thread
 * and flag supersedes an older one, which is removed without a request. Send
 * actions keep their stored idempotency key so a retry cannot double-send.
 */
export async function flushOutbox(accountId: string): Promise<FlushResult> {
  if (!isOnline()) {
    const pending = await listOutbox(accountId);
    return { sent: 0, failed: 0, remaining: pending.length };
  }

  const entries = await listOutbox(accountId);
  const superseded = new Set<string>();
  const seen = new Set<string>();
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]!;
    if (entry.op === 'send' || entry.op === 'draft') continue;
    const key = `${entry.op}:${entry.threadId}`;
    if (seen.has(key)) superseded.add(entry.id);
    else seen.add(key);
  }

  let sent = 0;
  let failed = 0;

  for (const entry of entries) {
    if (superseded.has(entry.id)) {
      await removeOutboxEntry(entry.id).catch(() => undefined);
      continue;
    }
    try {
      await replay(entry);
      await removeOutboxEntry(entry.id);
      sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : `Could not apply ${ACTION_LABEL[entry.op as MailboxOperation] ?? 'change'}.`;
      const retryable = isNetworkFailure(error);
      await markOutboxEntry(entry, {
        attempts: entry.attempts + 1,
        lastError: message,
        status: retryable ? 'pending' : 'failed',
      }).catch(() => undefined);
      failed += 1;
      if (retryable) break;
    }
  }

  const remaining = await listOutbox(accountId).catch(() => []);
  return { sent, failed, remaining: remaining.length };
}

export async function pendingActions(accountId: string): Promise<OutboxEntry[]> {
  return listOutbox(accountId);
}

export async function clearLocalMailCache(accountId: string): Promise<void> {
  await clearAccountCache(accountId);
}
