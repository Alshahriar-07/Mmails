import { apiBaseUrl, apiUrl, localApiHeaders } from '../data/platform';

export type Category = 'inbox' | 'auth' | 'channels' | 'github' | 'others';
export type UpdateKind = 'social' | 'promotions' | 'newsletters';
export type CategorySource = 'default' | 'rule' | 'manual' | 'auth_detection';
export type ThemeMode = 'light' | 'dark' | 'system';
export type Accent = 'blue' | 'indigo' | 'violet' | 'teal' | 'green' | 'rose';
export type RemoteImagePolicy = 'block' | 'ask' | 'allow';

export interface User {
  id: string;
  email: string;
  name: string | null;
  pictureUrl: string | null;
}

export interface Account {
  id: string;
  email: string;
  displayName: string | null;
  avatarUrl: string | null;
  status: 'connected' | 'needs_reauth' | 'disconnected' | 'error';
  syncEnabled: boolean;
}

export interface Settings {
  theme: ThemeMode;
  accent: Accent;
  textSize: 'small' | 'default' | 'large';
  density: 'comfortable' | 'compact';
  pageSize: number;
  defaultCategory: Category;
  categoryOrder: Category[];
  categoryVisibility: Record<Category, boolean>;
  senderGrouping: boolean;
  showUnreadCounts: boolean;
  otpPopupEnabled: boolean;
  otpWindowMinutes: number;
  otpCopyConfirmation: boolean;
  otpSuppressMinutes: number;
  remoteImages: RemoteImagePolicy;
  notificationsInApp: boolean;
  notificationsBrowser: boolean;
  notificationsCategories: Category[];
  analyticsEnabled: boolean;
  syncPollEnabled: boolean;
  reducedMotion: boolean;
}

export interface SyncInfo {
  historyId: string | null;
  initialSyncCompletedAt: string | null;
  lastSyncStartedAt: string | null;
  lastSyncCompletedAt: string | null;
  lastError: string | null;
  status: 'idle' | 'syncing' | 'error' | 'needs_reauth';
  oldestMessageAt: string | null;
  olderSyncExhausted: boolean;
}

export interface Meta {
  version: string;
  publisher: string;
  creator: string;
  googleConfigured: boolean;
  pollIntervalMs: number;
  otpWindowMinutes: number;
  maxAttachmentBytes: number;
}

export interface MeResponse {
  user: User;
  account: Account | null;
  settings: Settings;
  sync: SyncInfo | null;
  meta: Meta;
}

export interface Thread {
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
  categorySource: CategorySource;
  categoryReason: string | null;
  updateKind: UpdateKind | null;
  isArchived: boolean;
  isTrashed: boolean;
  isStarred: boolean;
  saved: boolean;
}

export interface ThreadListResponse {
  items: Thread[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

export interface Attachment {
  attachmentId: string;
  filename: string;
  mimeType: string;
  size: number;
  inline: boolean;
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
  attachments: Attachment[];
  hasBlockedImages: boolean;
  bodyError: boolean;
  messageIdHeader: string | null;
  references: string[];
}

export interface ThreadDetail {
  thread: Thread;
  messages: ReaderMessage[];
  truncated: boolean;
  imagesAllowed: boolean;
  remoteImagePolicy: RemoteImagePolicy;
}

export interface RecentOtp {
  messageId: string;
  threadId: string;
  gmailThreadId: string;
  issuer: string;
  code: string;
  confidence: 'high';
  receivedAt: string;
  expiresInMinutes: number | null;
  subject: string | null;
}

export interface Rule {
  id: string;
  name: string;
  enabled: boolean;
  position: number;
  conditionType: 'sender' | 'domain' | 'subject' | 'gmail_label';
  conditionValue: string;
  targetCategory: Category;
}

export interface WhyHere {
  threadId: string;
  currentCategory: Category;
  currentSource: CategorySource;
  reason: string | null;
  detected: { category: Category; reason: string; source: string; updateKind: string | null } | null;
  overrides: Array<{ id: string; category: Category; scope: string; reason: string | null }>;
  securitySensitive: boolean;
  matchedRule: { id: string; name: string; condition: string } | null;
}

export interface Counts {
  counts: Record<Category, { unread: number; total: number }>;
}

export interface SyncStatus {
  accountStatus: string;
  syncing: boolean;
  sync: {
    status: string;
    historyId: string | null;
    initialSyncCompletedAt: string | null;
    lastSyncStartedAt: string | null;
    lastSyncCompletedAt: string | null;
    lastError: string | null;
    oldestMessageAt: string | null;
    olderSyncExhausted: boolean;
    initialInProgress: boolean;
  } | null;
  counts: Record<Category, { unread: number; total: number }>;
}

export interface ComposeAttachment {
  filename: string;
  mimeType: string;
  data: string;
  size: number;
}

export interface ComposePayload {
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
  attachments: Array<{ filename: string; mimeType: string; data: string }>;
  threadId?: string | null;
  inReplyTo?: string | null;
  references?: string[] | null;
}

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: unknown = null,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }

  get securityWarning(): boolean {
    return Boolean(
      this.details &&
        typeof this.details === 'object' &&
        (this.details as { securityWarning?: boolean }).securityWarning,
    );
  }

  get checkSent(): boolean {
    return Boolean(
      this.details && typeof this.details === 'object' && (this.details as { checkSent?: boolean }).checkSent,
    );
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    const localHeaders = await localApiHeaders();
    response = await fetch(`${apiBaseUrl()}${path}`, {
      credentials: 'include',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...localHeaders,
        ...(init.headers ?? {}),
      },
      ...init,
    });
  } catch {
    throw new ApiRequestError(0, 'network_error', 'You appear to be offline. Check your connection and try again.', null, true);
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as
      | { error?: { code?: string; message?: string; details?: unknown; retryable?: boolean } }
      | null;
    throw new ApiRequestError(
      response.status,
      payload?.error?.code ?? 'unknown_error',
      payload?.error?.message ?? 'Something went wrong. Please try again.',
      payload?.error?.details ?? null,
      payload?.error?.retryable ?? response.status >= 500,
    );
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

function query(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const serialized = search.toString();
  return serialized ? `?${serialized}` : '';
}

export const api = {
  me: () => request<MeResponse>('/me'),
  handoff: (code: string) =>
    request<{ ok: boolean; destination: string }>('/auth/handoff', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  logout: () => request<{ ok: boolean }>('/auth/logout', { method: 'POST' }),
  disconnect: () => request<{ ok: boolean }>('/auth/disconnect', { method: 'POST' }),
  deleteAccount: () =>
    request<{ ok: boolean }>('/auth/delete-account', {
      method: 'POST',
      body: JSON.stringify({ confirm: 'DELETE' }),
    }),

  messages: {
    list: (params: {
      category?: Category;
      updateKind?: UpdateKind;
      unreadOnly?: boolean;
      includeArchived?: boolean;
      starredOnly?: boolean;
      sentOnly?: boolean;
      page?: number;
      pageSize?: number;
    }) =>
      request<ThreadListResponse>(
        `/messages${query({
          category: params.category,
          updateKind: params.updateKind,
          unreadOnly: params.unreadOnly,
          includeArchived: params.includeArchived,
          starred: params.starredOnly,
          sent: params.sentOnly,
          page: params.page,
          pageSize: params.pageSize,
        })}`,
      ),
    counts: () => request<Counts>('/messages/counts'),
    get: (threadId: string, allowImages = false) =>
      request<ThreadDetail>(`/messages/${threadId}${query({ allowImages: allowImages ? '1' : undefined })}`),
    read: (threadId: string, unread: boolean) =>
      request<{ ok: boolean }>(`/messages/${threadId}/read`, {
        method: 'POST',
        body: JSON.stringify({ unread }),
      }),
    archive: (threadId: string, archived: boolean) =>
      request<{ ok: boolean }>(`/messages/${threadId}/archive`, {
        method: 'POST',
        body: JSON.stringify({ archived }),
      }),
    star: (threadId: string, starred: boolean) =>
      request<{ ok: boolean }>(`/messages/${threadId}/star`, {
        method: 'POST',
        body: JSON.stringify({ starred }),
      }),
    trash: (threadId: string) => request<{ ok: boolean }>(`/messages/${threadId}/trash`, { method: 'POST' }),
    untrash: (threadId: string) => request<{ ok: boolean }>(`/messages/${threadId}/untrash`, { method: 'POST' }),
    attachmentUrl: (threadId: string, gmailMessageId: string, attachmentId: string) =>
      apiUrl(`/messages/${threadId}/attachments/${gmailMessageId}/${attachmentId}`),
  },

  categories: {
    move: (input: {
      threadId: string;
      category: Category;
      scope: 'thread' | 'message' | 'sender' | 'domain';
      gmailMessageId?: string;
      createRule?: boolean;
      acknowledgeSecurity?: boolean;
      applyToExistingMail?: boolean;
    }) =>
      request<{ threadId: string; overrideId: string; ruleId: string | null; category: Category }>(
        '/categories/move',
        { method: 'POST', body: JSON.stringify(input) },
      ),
    undo: (overrideId: string) =>
      request<{ ok: boolean }>('/categories/undo', {
        method: 'POST',
        body: JSON.stringify({ overrideId }),
      }),
    why: (threadId: string) => request<WhyHere>(`/categories/why/${threadId}`),
  },

  rules: {
    list: () => request<{ rules: Rule[] }>('/rules'),
    create: (input: Omit<Rule, 'id' | 'position'>) =>
      request<{ rule: Rule }>('/rules', { method: 'POST', body: JSON.stringify(input) }),
    update: (id: string, input: Partial<Omit<Rule, 'id' | 'position'>>) =>
      request<{ rule: Rule }>(`/rules/${id}`, { method: 'PATCH', body: JSON.stringify(input) }),
    remove: (id: string) => request<{ ok: boolean }>(`/rules/${id}`, { method: 'DELETE' }),
    reorder: (orderedIds: string[]) =>
      request<{ rules: Rule[] }>('/rules/reorder', {
        method: 'POST',
        body: JSON.stringify({ orderedIds }),
      }),
    test: (input: Pick<Rule, 'conditionType' | 'conditionValue' | 'targetCategory'>) =>
      request<{
        rule: Rule;
        sampleSize: number;
        matches: Array<{ threadId: string; subject: string | null; sender: string | null; previousCategory: Category }>;
      }>('/rules/test', { method: 'POST', body: JSON.stringify(input) }),
    apply: (id: string) => request<{ updated: number }>(`/rules/${id}/apply`, { method: 'POST' }),
  },

  sync: {
    now: () =>
      request<{ mode: string; stored: number; initialCompleted: boolean; hasMore: boolean }>('/sync', {
        method: 'POST',
      }),
    older: () =>
      request<{ stored: number; hasMore: boolean }>('/sync/older', {
        method: 'POST',
      }),
    status: () => request<SyncStatus>('/sync/status'),
  },

  otp: {
    recent: () => request<{ items: RecentOtp[]; windowMinutes: number }>('/otp/recent'),
    dismiss: (messageId: string) =>
      request<{ ok: boolean }>('/otp/dismiss', {
        method: 'POST',
        body: JSON.stringify({ messageId }),
      }),
  },

  search: (params: {
    q?: string;
    sender?: string;
    category?: Category;
    unread?: boolean;
    hasAttachment?: boolean;
    after?: string;
    before?: string;
    pageToken?: string;
  }) =>
    request<{
      items: Thread[];
      nextPageToken: string | null;
      gmailEstimate: number | null;
      query: string;
    }>(`/search${query(params)}`),

  updates: (kind?: UpdateKind, page = 1) =>
    request<ThreadListResponse>(`/updates${query({ kind, page })}`),

  saved: {
    list: (page = 1) => request<ThreadListResponse>(`/saved${query({ page })}`),
    toggle: (threadId: string) =>
      request<{ saved: boolean }>(`/saved/${threadId}/toggle`, { method: 'POST' }),
  },

  settings: {
    get: () => request<{ settings: Settings }>('/settings'),
    update: (patch: Partial<Settings>) =>
      request<{ settings: Settings }>('/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    reset: () => request<{ settings: Settings }>('/settings/reset', { method: 'POST' }),
  },

  drafts: {
    save: (payload: ComposePayload & { draftId?: string | null }) =>
      request<{ draftId: string; savedAt: string }>('/drafts', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    remove: (draftId: string) => request<{ ok: boolean }>(`/drafts/${draftId}`, { method: 'DELETE' }),
  },

  send: (payload: ComposePayload & { idempotencyKey: string; draftId?: string | null }) =>
    request<{ status: 'sent' | 'already_sent'; gmailMessageId: string; gmailThreadId: string | null }>('/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export function oauthStartUrl(): string {
  return '/api/auth/google/start';
}
