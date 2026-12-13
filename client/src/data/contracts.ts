/**
 * Local data contracts.
 *
 * These types are the shared boundary between the UI, the local store and the
 * Android local API. The Rust backend mirrors the same shapes in
 * `android/rust-core/src/contracts.rs`. Both sides carry an explicit contract
 * version so a stale local database or an older native backend is detected
 * instead of silently misread.
 */

import type { Category, ComposePayload, Thread, ThreadDetail } from '../lib/api';

export const CONTRACTS_VERSION = 1;

export interface CacheEnvelope<T> {
  /** Contract version the payload was written with. */
  v: number;
  /** Account the payload belongs to. Prevents cross-account cache leaks. */
  accountId: string;
  savedAt: string;
  value: T;
}

export interface ThreadPageCache {
  key: string;
  accountId: string;
  signature: string;
  savedAt: string;
  page: number;
  pageSize: number;
  total: number;
  hasMore: boolean;
  items: Thread[];
}

export type MailboxOperation = 'read' | 'star' | 'archive' | 'trash' | 'untrash';

export interface PendingMailboxAction {
  id: string;
  accountId: string;
  op: MailboxOperation;
  threadId: string;
  /** read: unread flag. star/archive: desired boolean value. */
  value: boolean;
  createdAt: string;
  attempts: number;
  lastError: string | null;
  status: 'pending' | 'failed';
}

export interface PendingSend {
  id: string;
  accountId: string;
  op: 'send';
  payload: ComposePayload;
  idempotencyKey: string;
  draftId: string | null;
  createdAt: string;
  attempts: number;
  lastError: string | null;
  status: 'pending' | 'failed';
}

export interface PendingDraft {
  id: string;
  accountId: string;
  op: 'draft';
  payload: ComposePayload;
  draftId: string | null;
  createdAt: string;
  attempts: number;
  lastError: string | null;
  status: 'pending' | 'failed';
}

export type OutboxEntry = PendingMailboxAction | PendingSend | PendingDraft;

export interface LocalExport {
  contractsVersion: number;
  exportedAt: string;
  accountId: string | null;
  threads: ThreadPageCache[];
  details: Array<CacheEnvelope<ThreadDetail>>;
  outbox: OutboxEntry[];
}

export interface StorageStatus {
  supported: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
  threadPages: number;
  threadDetails: number;
  outbox: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

const CATEGORIES: Category[] = ['inbox', 'auth', 'channels', 'github', 'others'];

export function isThread(value: unknown): value is Thread {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    typeof value.gmailThreadId === 'string' &&
    typeof value.lastMessageAt === 'string' &&
    typeof value.messageCount === 'number' &&
    typeof value.unreadCount === 'number' &&
    typeof value.isArchived === 'boolean' &&
    typeof value.isTrashed === 'boolean' &&
    typeof value.isStarred === 'boolean' &&
    CATEGORIES.includes(value.category as Category) &&
    isRecord(value.participant)
  );
}

export function isThreadPageCache(value: unknown): value is ThreadPageCache {
  if (!isRecord(value)) return false;
  return (
    typeof value.key === 'string' &&
    typeof value.accountId === 'string' &&
    typeof value.signature === 'string' &&
    Array.isArray(value.items) &&
    value.items.every(isThread)
  );
}

export function isThreadDetail(value: unknown): value is ThreadDetail {
  if (!isRecord(value)) return false;
  return (
    isThread(value.thread) &&
    Array.isArray(value.messages) &&
    typeof value.imagesAllowed === 'boolean' &&
    typeof value.truncated === 'boolean'
  );
}

export function isCacheEnvelope<T>(
  value: unknown,
  validate: (payload: unknown) => payload is T,
): value is CacheEnvelope<T> {
  if (!isRecord(value)) return false;
  return (
    typeof value.v === 'number' &&
    typeof value.accountId === 'string' &&
    typeof value.savedAt === 'string' &&
    validate(value.value)
  );
}

export function isOutboxEntry(value: unknown): value is OutboxEntry {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || typeof value.accountId !== 'string') return false;
  if (value.op === 'send' || value.op === 'draft') {
    return isRecord(value.payload) && typeof value.createdAt === 'string';
  }
  return (
    ['read', 'star', 'archive', 'trash', 'untrash'].includes(String(value.op)) &&
    typeof value.threadId === 'string' &&
    typeof value.value === 'boolean'
  );
}

/** Validate a compose payload before it enters the outbox. */
export function isComposePayload(value: unknown): value is ComposePayload {
  if (!isRecord(value)) return false;
  return (
    isStringArray(value.to) &&
    isStringArray(value.cc) &&
    isStringArray(value.bcc) &&
    typeof value.subject === 'string' &&
    typeof value.body === 'string' &&
    Array.isArray(value.attachments) &&
    value.attachments.every(
      (item) =>
        isRecord(item) &&
        typeof item.filename === 'string' &&
        typeof item.mimeType === 'string' &&
        typeof item.data === 'string',
    )
  );
}
