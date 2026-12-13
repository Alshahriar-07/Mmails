import { describe, expect, it } from 'vitest';
import {
  CONTRACTS_VERSION,
  isComposePayload,
  isOutboxEntry,
  isThread,
  isThreadDetail,
} from '../src/data/contracts';

const thread = {
  id: 't1',
  gmailThreadId: 'g1',
  subject: 'Hello',
  snippet: 'Hi there',
  participant: { name: 'A', email: 'a@github.com' },
  participants: [],
  lastMessageAt: '2026-12-01T10:00:00.000Z',
  messageCount: 1,
  unreadCount: 1,
  hasAttachments: false,
  category: 'inbox',
  categorySource: 'default',
  categoryReason: null,
  updateKind: null,
  isArchived: false,
  isTrashed: false,
  isStarred: false,
  saved: false,
};

describe('local data contracts', () => {
  it('has an explicit contract version', () => {
    expect(CONTRACTS_VERSION).toBe(1);
  });

  it('accepts a valid cached thread', () => {
    expect(isThread(thread)).toBe(true);
  });

  it('rejects a thread with an unknown category or missing identity', () => {
    expect(isThread({ ...thread, category: 'spam' })).toBe(false);
    expect(isThread({ ...thread, id: undefined })).toBe(false);
    expect(isThread(null)).toBe(false);
  });

  it('accepts a valid thread detail and rejects a malformed one', () => {
    const detail = {
      thread,
      messages: [],
      truncated: false,
      imagesAllowed: false,
      remoteImagePolicy: 'block',
    };
    expect(isThreadDetail(detail)).toBe(true);
    expect(isThreadDetail({ ...detail, thread: { id: 't1' } })).toBe(false);
  });

  it('validates queued mailbox actions', () => {
    const action = {
      id: 'a1',
      accountId: 'acct',
      op: 'star',
      threadId: 't1',
      value: true,
      createdAt: '2026-12-01T10:00:00.000Z',
      attempts: 0,
      lastError: null,
      status: 'pending',
    };
    expect(isOutboxEntry(action)).toBe(true);
    expect(isOutboxEntry({ ...action, op: 'delete-everything' })).toBe(false);
  });

  it('validates a queued send before it enters the outbox', () => {
    const payload = {
      to: ['a@example.com'],
      cc: [],
      bcc: [],
      subject: 'Hi',
      body: 'Body',
      attachments: [],
    };
    expect(isComposePayload(payload)).toBe(true);
    expect(isComposePayload({ ...payload, to: 'a@example.com' })).toBe(false);
    expect(isComposePayload({ ...payload, attachments: [{ filename: 1 }] })).toBe(false);
  });
});
