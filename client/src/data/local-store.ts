/**
 * Account-scoped local persistence.
 *
 * Email threads, opened conversations, drafts and queued actions live in
 * IndexedDB on the web and (on Android) behind the local API. Nothing here is
 * treated as permanent: the browser can evict it, and the UI says so.
 */

import type { ComposePayload, Thread, ThreadDetail } from '../lib/api';
import {
  CONTRACTS_VERSION,
  isCacheEnvelope,
  isComposePayload,
  isOutboxEntry,
  isThreadDetail,
  isThreadPageCache,
  type CacheEnvelope,
  type LocalExport,
  type MailboxOperation,
  type OutboxEntry,
  type PendingMailboxAction,
  type PendingSend,
  type StorageStatus,
  type ThreadPageCache,
} from './contracts';
import {
  idbClear,
  idbDelete,
  idbGet,
  idbGetAll,
  idbGetAllByIndex,
  idbPut,
  idbPutMany,
  STORES,
} from './idb';

type DetailRecord = CacheEnvelope<ThreadDetail> & { key: string };
interface KvRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

function threadPageKey(accountId: string, signature: string, page: number): string {
  return `${accountId}:${signature}:${page}`;
}

function detailKey(accountId: string, threadId: string): string {
  return `${accountId}:${threadId}`;
}

export function listSignature(params: Record<string, string | number | boolean | undefined>): string {
  return Object.keys(params)
    .filter((key) => params[key] !== undefined)
    .sort()
    .map((key) => `${key}=${String(params[key])}`)
    .join('&');
}

export async function saveThreadPage(page: ThreadPageCache): Promise<void> {
  await idbPut(STORES.threads, page);
}

export async function readThreadPage(
  accountId: string,
  signature: string,
  page: number,
): Promise<ThreadPageCache | null> {
  const record = await idbGet<unknown>(STORES.threads, threadPageKey(accountId, signature, page));
  if (!record || !isThreadPageCache(record)) return null;
  return record;
}

/** Drop older cached pages of the same list so storage does not grow forever. */
export async function pruneThreadPages(accountId: string, keepPerSignature = 5): Promise<void> {
  const records = await idbGetAllByIndex<ThreadPageCache>(STORES.threads, 'accountId', accountId);
  const bySignature = new Map<string, ThreadPageCache[]>();
  for (const record of records) {
    const list = bySignature.get(record.signature) ?? [];
    list.push(record);
    bySignature.set(record.signature, list);
  }
  for (const list of bySignature.values()) {
    list.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
    for (const stale of list.slice(keepPerSignature)) await idbDelete(STORES.threads, stale.key);
  }
}

export async function saveThreadDetail(accountId: string, detail: ThreadDetail): Promise<void> {
  const record: DetailRecord = {
    key: detailKey(accountId, detail.thread.id),
    v: CONTRACTS_VERSION,
    accountId,
    savedAt: new Date().toISOString(),
    value: detail,
  };
  await idbPut(STORES.details, record);
}

export async function readThreadDetail(accountId: string, threadId: string): Promise<ThreadDetail | null> {
  const record = await idbGet<unknown>(STORES.details, detailKey(accountId, threadId));
  if (!record || !isCacheEnvelope(record, isThreadDetail)) return null;
  return record.value;
}

/** Apply an optimistic change to every cached copy of one conversation. */
export async function patchCachedThread(
  accountId: string,
  threadId: string,
  patch: Partial<Thread>,
): Promise<void> {
  const pages = await idbGetAllByIndex<ThreadPageCache>(STORES.threads, 'accountId', accountId);
  const updated: ThreadPageCache[] = [];
  for (const page of pages) {
    if (!page.items.some((item) => item.id === threadId)) continue;
    updated.push({
      ...page,
      items: page.items.map((item) => (item.id === threadId ? { ...item, ...patch } : item)),
    });
  }
  await idbPutMany(STORES.threads, updated);

  const detail = await readThreadDetail(accountId, threadId);
  if (detail) {
    await saveThreadDetail(accountId, {
      ...detail,
      thread: { ...detail.thread, ...patch },
      messages:
        patch.unreadCount === 0
          ? detail.messages.map((message) => ({ ...message, isUnread: false }))
          : patch.isStarred !== undefined
            ? detail.messages.map((message) => ({ ...message, isStarred: patch.isStarred as boolean }))
            : detail.messages,
    });
  }
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export async function enqueueMailboxAction(
  accountId: string,
  op: MailboxOperation,
  threadId: string,
  value: boolean,
): Promise<PendingMailboxAction> {
  const action: PendingMailboxAction = {
    id: newId(),
    accountId,
    op,
    threadId,
    value,
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
    status: 'pending',
  };
  await idbPut(STORES.outbox, action);
  return action;
}

export async function enqueueSend(
  accountId: string,
  payload: ComposePayload,
  idempotencyKey: string,
  draftId: string | null,
): Promise<PendingSend> {
  const action: PendingSend = {
    id: newId(),
    accountId,
    op: 'send',
    payload,
    idempotencyKey,
    draftId,
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
    status: 'pending',
  };
  await idbPut(STORES.outbox, action);
  return action;
}

export async function listOutbox(accountId: string): Promise<OutboxEntry[]> {
  const rows = await idbGetAllByIndex<unknown>(STORES.outbox, 'accountId', accountId);
  return rows
    .filter(isOutboxEntry)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function listAllOutbox(): Promise<OutboxEntry[]> {
  const rows = await idbGetAll<unknown>(STORES.outbox);
  return rows.filter(isOutboxEntry);
}

export async function removeOutboxEntry(id: string): Promise<void> {
  await idbDelete(STORES.outbox, id);
}

export async function markOutboxEntry(
  entry: OutboxEntry,
  patch: { attempts: number; lastError: string | null; status: 'pending' | 'failed' },
): Promise<void> {
  await idbPut(STORES.outbox, { ...entry, ...patch });
}

export interface LocalDraft {
  id: string;
  accountId: string;
  payload: ComposePayload;
  serverDraftId: string | null;
  savedAt: string;
}

export async function saveLocalDraft(
  accountId: string,
  payload: ComposePayload,
  draftId: string | null,
): Promise<LocalDraft> {
  const draft: LocalDraft = {
    id: draftId ?? newId(),
    accountId,
    payload,
    serverDraftId: draftId && !draftId.startsWith('local-') ? draftId : null,
    savedAt: new Date().toISOString(),
  };
  await idbPut(STORES.drafts, draft);
  return draft;
}

export async function getLocalDraft(id: string): Promise<LocalDraft | null> {
  const draft = await idbGet<LocalDraft>(STORES.drafts, id);
  if (!draft || !isComposePayload(draft.payload)) return null;
  return draft;
}

export async function listLocalDrafts(accountId: string): Promise<LocalDraft[]> {
  const drafts = await idbGetAllByIndex<LocalDraft>(STORES.drafts, 'accountId', accountId);
  return drafts
    .filter((draft) => isComposePayload(draft.payload))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function deleteLocalDraft(id: string): Promise<void> {
  await idbDelete(STORES.drafts, id);
}

export async function setKv(key: string, value: unknown): Promise<void> {
  await idbPut(STORES.kv, { key, value, updatedAt: new Date().toISOString() } satisfies KvRecord);
}

export async function getKv<T>(key: string): Promise<T | null> {
  const record = await idbGet<KvRecord>(STORES.kv, key);
  return record ? (record.value as T) : null;
}

export async function clearAccountCache(accountId: string): Promise<void> {
  const pages = await idbGetAllByIndex<ThreadPageCache>(STORES.threads, 'accountId', accountId);
  for (const page of pages) await idbDelete(STORES.threads, page.key);
  const details = await idbGetAllByIndex<DetailRecord>(STORES.details, 'accountId', accountId);
  for (const detail of details) await idbDelete(STORES.details, detail.key);
  const drafts = await idbGetAllByIndex<LocalDraft>(STORES.drafts, 'accountId', accountId);
  for (const draft of drafts) await idbDelete(STORES.drafts, draft.id);
  const outbox = await idbGetAllByIndex<OutboxEntry>(STORES.outbox, 'accountId', accountId);
  for (const entry of outbox) await idbDelete(STORES.outbox, entry.id);
}

export async function clearAllLocalData(): Promise<void> {
  await Promise.all(Object.values(STORES).map((store) => idbClear(store)));
}

export async function storageStatus(accountId: string | null): Promise<StorageStatus> {
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const estimate = await navigator.storage.estimate();
      usageBytes = estimate.usage ?? null;
      quotaBytes = estimate.quota ?? null;
    }
  } catch {
    // Estimates are optional.
  }
  try {
    const pages = accountId
      ? await idbGetAllByIndex<ThreadPageCache>(STORES.threads, 'accountId', accountId)
      : await idbGetAll<ThreadPageCache>(STORES.threads);
    const details = accountId
      ? await idbGetAllByIndex<DetailRecord>(STORES.details, 'accountId', accountId)
      : await idbGetAll<DetailRecord>(STORES.details);
    const outbox = accountId
      ? await idbGetAllByIndex<OutboxEntry>(STORES.outbox, 'accountId', accountId)
      : await idbGetAll<OutboxEntry>(STORES.outbox);
    return {
      supported: typeof indexedDB !== 'undefined',
      usageBytes,
      quotaBytes,
      threadPages: pages.length,
      threadDetails: details.length,
      outbox: outbox.length,
    };
  } catch {
    return {
      supported: false,
      usageBytes,
      quotaBytes,
      threadPages: 0,
      threadDetails: 0,
      outbox: 0,
    };
  }
}

export async function exportLocalData(accountId: string | null): Promise<LocalExport> {
  const pages = accountId
    ? await idbGetAllByIndex<ThreadPageCache>(STORES.threads, 'accountId', accountId)
    : await idbGetAll<ThreadPageCache>(STORES.threads);
  const details = accountId
    ? await idbGetAllByIndex<DetailRecord>(STORES.details, 'accountId', accountId)
    : await idbGetAll<DetailRecord>(STORES.details);
  const outbox = accountId
    ? await idbGetAllByIndex<OutboxEntry>(STORES.outbox, 'accountId', accountId)
    : await idbGetAll<OutboxEntry>(STORES.outbox);
  return {
    contractsVersion: CONTRACTS_VERSION,
    exportedAt: new Date().toISOString(),
    accountId,
    threads: pages.filter(isThreadPageCache),
    details: details.filter((entry) => isCacheEnvelope(entry, isThreadDetail)),
    outbox: outbox.filter(isOutboxEntry),
  };
}

/** Validate and import a previously exported local database. */
export async function importLocalData(payload: unknown): Promise<{ threads: number; outbox: number }> {
  if (typeof payload !== 'object' || payload === null) throw new Error('The backup is not valid JSON data.');
  const candidate = payload as Partial<LocalExport>;
  if (candidate.contractsVersion !== CONTRACTS_VERSION) {
    throw new Error('This backup comes from a different local data version.');
  }
  if (!Array.isArray(candidate.threads) || !Array.isArray(candidate.outbox)) {
    throw new Error('This backup is missing its conversation cache.');
  }
  const threads = candidate.threads.filter(isThreadPageCache);
  const outbox = candidate.outbox.filter(isOutboxEntry);
  await idbPutMany(STORES.threads, threads);
  await idbPutMany(STORES.outbox, outbox);
  return { threads: threads.length, outbox: outbox.length };
}
