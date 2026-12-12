import { ApiError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { getAccessToken, invalidateAccessToken, markNeedsReauth } from '../tokens';
import { METADATA_HEADERS } from './parse';
import type {
  GmailHistory,
  GmailMessage,
  GmailMessageList,
  GmailProfile,
  GmailThread,
} from './types';

const GMAIL_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly reason: string,
    message: string,
    public readonly retryable: boolean,
    public readonly needsReauth = false,
  ) {
    super(message);
    this.name = 'GmailApiError';
  }

  get isHistoryExpired(): boolean {
    return this.status === 404;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  query?: Record<string, string | number | string[] | undefined>;
  body?: unknown;
  allow404?: boolean;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function shouldRetryGmailRequest(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  attempt: number,
  maxAttempts: number,
): boolean {
  if (attempt + 1 >= maxAttempts) return false;
  if (method === 'POST' && /\/messages\/send(?:$|\?)/.test(path)) return false;
  return true;
}

function buildQuery(query: RequestOptions['query']): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else {
      params.set(key, String(value));
    }
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : '';
}

export class GmailClient {
  private readonly maxAttempts = 3;

  constructor(private readonly accountId: string) {}

  private async send(path: string, options: RequestOptions, attempt = 0): Promise<Response> {
    const accessToken = await getAccessToken(this.accountId);
    const url = `${GMAIL_BASE}${path}${buildQuery(options.query)}`;

    let response: Response;
    try {
      response = await fetch(url, {
        method: options.method ?? 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch {
      if (shouldRetryGmailRequest(options.method ?? 'GET', path, attempt, this.maxAttempts)) {
        await sleep(400 * 2 ** attempt);
        return this.send(path, options, attempt + 1);
      }
      throw new GmailApiError(503, 'network_error', 'Could not reach Gmail. Check your connection.', true);
    }

    if (response.status === 401) {
      await invalidateAccessToken(this.accountId);
      if (attempt === 0 && shouldRetryGmailRequest(options.method ?? 'GET', path, attempt, this.maxAttempts)) {
        return this.send(path, options, attempt + 1);
      }
      await markNeedsReauth(this.accountId, 'Gmail rejected our access token.');
      throw new GmailApiError(401, 'unauthorized', 'Gmail access expired. Reconnect your account.', false, true);
    }

    if (response.status === 429 || (response.status === 403 && (await this.isQuotaResponse(response)))) {
      if (shouldRetryGmailRequest(options.method ?? 'GET', path, attempt, this.maxAttempts)) {
        const retryAfter = Number(response.headers.get('retry-after') ?? 0);
        const waitMs = retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt;
        logger.warn('gmail_quota_backoff', { accountId: this.accountId, attempt, waitMs });
        await sleep(waitMs);
        return this.send(path, options, attempt + 1);
      }
      throw new GmailApiError(429, 'rate_limit', 'Gmail rate limit reached. Mmails will retry shortly.', true);
    }

    if (response.status >= 500 && shouldRetryGmailRequest(options.method ?? 'GET', path, attempt, this.maxAttempts)) {
      await sleep(400 * 2 ** attempt);
      return this.send(path, options, attempt + 1);
    }

    if (response.status === 404 && options.allow404) {
      return response;
    }

    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as {
        error?: {
          message?: string;
          status?: string;
          errors?: Array<{ reason?: string; message?: string }>;
        };
      };
      const reason = payload.error?.errors?.[0]?.reason ?? payload.error?.status ?? `http_${response.status}`;
      const detail = payload.error?.message ?? payload.error?.errors?.[0]?.message ?? '';
      logger.warn('gmail_api_error', { status: response.status, reason, path });
      if (reason === 'insufficientPermissions' || reason === 'forbidden') {
        throw new GmailApiError(403, reason, 'Mmails needs Gmail permission. Reconnect your account.', false, true);
      }
      if (
        response.status === 403 &&
        (/accessNotConfigured|SERVICE_DISABLED/i.test(reason) ||
          /has not been used in project|Gmail API.*disabled|it is disabled/i.test(detail))
      ) {
        throw new GmailApiError(
          403,
          'gmail_api_disabled',
          'The Gmail API is disabled for this Google Cloud project. Enable it in Google Cloud Console, then run Sync now.',
          false,
        );
      }
      throw new GmailApiError(
        response.status,
        reason,
        'Gmail returned an unexpected error.',
        response.status >= 500,
      );
    }

    return response;
  }

  private async isQuotaResponse(response: Response): Promise<boolean> {
    const clone = response.clone();
    const payload = (await clone.json().catch(() => ({}))) as {
      error?: { errors?: Array<{ reason?: string }> };
    };
    const reason = payload.error?.errors?.[0]?.reason ?? '';
    return /rateLimitExceeded|userRateLimitExceeded|quotaExceeded|dailyLimitExceeded/i.test(reason);
  }

  private async json<T>(path: string, options: RequestOptions): Promise<T> {
    const response = await this.send(path, options);
    return (await response.json()) as T;
  }

  async getProfile(): Promise<GmailProfile> {
    return this.json<GmailProfile>('/profile', {});
  }

  async listMessages(params: {
    q?: string;
    pageToken?: string;
    maxResults?: number;
    labelIds?: string[];
  }): Promise<GmailMessageList> {
    return this.json<GmailMessageList>('/messages', {
      query: {
        q: params.q,
        pageToken: params.pageToken,
        maxResults: Math.min(params.maxResults ?? 50, 100),
        labelIds: params.labelIds,
      },
    });
  }

  async getMessage(messageId: string, format: 'metadata' | 'full' | 'raw' = 'metadata'): Promise<GmailMessage> {
    return this.json<GmailMessage>(`/messages/${encodeURIComponent(messageId)}`, {
      query: { format, metadataHeaders: format === 'metadata' ? METADATA_HEADERS : undefined },
    });
  }

  async getThread(threadId: string): Promise<GmailThread> {
    return this.json<GmailThread>(`/threads/${encodeURIComponent(threadId)}`, {
      query: { format: 'full' },
    });
  }

  async getAttachment(messageId: string, attachmentId: string): Promise<Buffer> {
    const payload = await this.json<{ data: string; size: number }>(
      `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
      {},
    );
    return Buffer.from(payload.data, 'base64url');
  }

  async listHistory(params: { startHistoryId: string; pageToken?: string; maxResults?: number }): Promise<GmailHistory> {
    return this.json<GmailHistory>('/history', {
      query: {
        startHistoryId: params.startHistoryId,
        pageToken: params.pageToken,
        maxResults: Math.min(params.maxResults ?? 100, 500),
        historyTypes: ['messageAdded', 'messageDeleted', 'labelAdded', 'labelRemoved'],
      },
    });
  }

  async modifyMessage(
    messageId: string,
    changes: { addLabelIds?: string[]; removeLabelIds?: string[] },
  ): Promise<GmailMessage> {
    return this.json<GmailMessage>(`/messages/${encodeURIComponent(messageId)}/modify`, {
      method: 'POST',
      body: changes,
    });
  }

  async modifyThread(
    threadId: string,
    changes: { addLabelIds?: string[]; removeLabelIds?: string[] },
  ): Promise<GmailThread> {
    return this.json<GmailThread>(`/threads/${encodeURIComponent(threadId)}/modify`, {
      method: 'POST',
      body: changes,
    });
  }

  async trashThread(threadId: string): Promise<GmailThread> {
    return this.json<GmailThread>(`/threads/${encodeURIComponent(threadId)}/trash`, { method: 'POST' });
  }

  async untrashThread(threadId: string): Promise<GmailThread> {
    return this.json<GmailThread>(`/threads/${encodeURIComponent(threadId)}/untrash`, { method: 'POST' });
  }

  async sendMessage(raw: string, threadId?: string): Promise<GmailMessage> {
    return this.json<GmailMessage>('/messages/send', {
      method: 'POST',
      body: threadId ? { raw, threadId } : { raw },
    });
  }

  async createDraft(raw: string, threadId?: string): Promise<{ id: string; message: GmailMessage }> {
    return this.json<{ id: string; message: GmailMessage }>('/drafts', {
      method: 'POST',
      body: { message: threadId ? { raw, threadId } : { raw } },
    });
  }

  async updateDraft(draftId: string, raw: string, threadId?: string): Promise<{ id: string; message: GmailMessage }> {
    return this.json<{ id: string; message: GmailMessage }>(`/drafts/${encodeURIComponent(draftId)}`, {
      method: 'PUT',
      body: { message: threadId ? { raw, threadId } : { raw } },
    });
  }

  async deleteDraft(draftId: string): Promise<void> {
    await this.send(`/drafts/${encodeURIComponent(draftId)}`, { method: 'DELETE', allow404: true });
  }

  /** Checks whether a message with the given RFC 5322 Message-ID already exists. */
  async findByMessageIdHeader(messageId: string): Promise<GmailMessageList> {
    const clean = messageId.replace(/^<|>$/g, '');
    return this.listMessages({ q: `rfc822msgid:${clean}`, maxResults: 5 });
  }
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof GmailApiError) {
    if (error.needsReauth) return new ApiError(401, 'needs_reauth', error.message);
    if (error.status === 429) return new ApiError(429, 'gmail_quota', error.message, { retryable: true });
    if (error.status >= 500) return new ApiError(503, 'gmail_unavailable', error.message, { retryable: true });
    return new ApiError(502, 'gmail_unavailable', error.message);
  }
  return new ApiError(500, 'internal_error', 'Something went wrong talking to Gmail.');
}
