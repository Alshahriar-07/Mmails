import type { RowDataPacket } from 'mysql2';
import { query, queryOne, execute } from '../db/pool';
import { decryptSecret, encryptSecret } from '../lib/crypto';
import { ApiError } from '../lib/errors';
import { logger } from '../lib/logger';
import {
  GoogleTokenError,
  refreshGoogleToken,
  type GoogleTokenSet,
} from './google-oauth';

interface CredentialRow extends RowDataPacket {
  account_id: string;
  refresh_token_enc: string;
  access_token_enc: string | null;
  access_token_expires_at: Date | null;
  scope: string;
  token_type: string;
}

export interface StoredCredentials {
  accountId: string;
  refreshToken: string;
  accessToken: string | null;
  expiresAt: Date | null;
  scope: string;
}

const refreshing = new Map<string, Promise<string>>();

export async function storeTokens(
  accountId: string,
  tokens: GoogleTokenSet,
  options: { keepRefreshTokenIfMissing?: boolean } = {},
): Promise<void> {
  const existing = await queryOne<CredentialRow>(
    'SELECT refresh_token_enc FROM oauth_credentials WHERE account_id = ?',
    [accountId],
  );

  let refreshEnc: string | null = null;
  if (tokens.refresh_token) {
    refreshEnc = encryptSecret(tokens.refresh_token);
  } else if (options.keepRefreshTokenIfMissing && existing?.refresh_token_enc) {
    refreshEnc = existing.refresh_token_enc;
  }

  const accessEnc = tokens.access_token ? encryptSecret(tokens.access_token) : null;
  const expiresAt =
    tokens.access_token && typeof tokens.expires_in === 'number'
      ? new Date(Date.now() + tokens.expires_in * 1000)
      : null;

  if (!refreshEnc) {
    if (!accessEnc) throw new ApiError(502, 'oauth_failed', 'Google did not return usable credentials.');
    return;
  }

  await execute(
    `INSERT INTO oauth_credentials
       (account_id, refresh_token_enc, access_token_enc, access_token_expires_at, scope, token_type)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       refresh_token_enc = VALUES(refresh_token_enc),
       access_token_enc = VALUES(access_token_enc),
       access_token_expires_at = VALUES(access_token_expires_at),
       scope = VALUES(scope),
       token_type = VALUES(token_type)`,
    [accountId, refreshEnc, accessEnc, expiresAt, tokens.scope ?? '', tokens.token_type ?? 'Bearer'],
  );
}

export async function loadCredentials(accountId: string): Promise<StoredCredentials | null> {
  const row = await queryOne<CredentialRow>(
    `SELECT account_id, refresh_token_enc, access_token_enc, access_token_expires_at, scope, token_type
     FROM oauth_credentials WHERE account_id = ?`,
    [accountId],
  );
  if (!row) return null;
  try {
    return {
      accountId: row.account_id,
      refreshToken: decryptSecret(row.refresh_token_enc),
      accessToken: row.access_token_enc ? decryptSecret(row.access_token_enc) : null,
      expiresAt: row.access_token_expires_at,
      scope: row.scope,
    };
  } catch (error) {
    logger.error('credential_decrypt_failed', { accountId });
    throw new ApiError(409, 'needs_reauth', 'Stored Gmail credentials could not be read. Reconnect your account.');
  }
}

export async function markNeedsReauth(accountId: string, reason: string): Promise<void> {
  await execute(`UPDATE mail_accounts SET status = 'needs_reauth' WHERE id = ?`, [accountId]);
  await execute(
    `INSERT INTO sync_states (account_id, sync_status, last_sync_error)
     VALUES (?, 'needs_reauth', ?)
     ON DUPLICATE KEY UPDATE sync_status = 'needs_reauth', last_sync_error = VALUES(last_sync_error)`,
    [accountId, reason.slice(0, 500)],
  );
  await execute('UPDATE oauth_credentials SET access_token_enc = NULL, access_token_expires_at = NULL WHERE account_id = ?', [
    accountId,
  ]);
}

async function refresh(accountId: string, refreshToken: string): Promise<string> {
  try {
    const tokens = await refreshGoogleToken(refreshToken);
    await storeTokens(accountId, tokens, { keepRefreshTokenIfMissing: true });
    await execute(`UPDATE mail_accounts SET status = 'connected' WHERE id = ? AND status = 'needs_reauth'`, [
      accountId,
    ]);
    return tokens.access_token;
  } catch (error) {
    if (error instanceof GoogleTokenError && (error.reason === 'invalid_grant' || error.reason === 'invalid_token')) {
      await markNeedsReauth(accountId, 'Gmail access was revoked or expired. Reconnect your account.');
      throw new ApiError(401, 'needs_reauth', 'Gmail access was revoked. Reconnect your account to continue.');
    }
    if (error instanceof GoogleTokenError && error.reason === 'network_error') {
      throw new ApiError(503, 'gmail_unavailable', 'Could not reach Google. We will retry shortly.', {
        retryable: true,
      });
    }
    logger.warn('google_refresh_failed', { accountId });
    throw new ApiError(502, 'oauth_failed', 'Could not refresh Gmail access. Try reconnecting your account.');
  }
}

export async function getAccessToken(accountId: string): Promise<string> {
  const credentials = await loadCredentials(accountId);
  if (!credentials) {
    throw new ApiError(401, 'needs_reauth', 'Connect a Gmail account to continue.');
  }

  if (
    credentials.accessToken &&
    credentials.expiresAt &&
    credentials.expiresAt.getTime() - 60_000 > Date.now()
  ) {
    return credentials.accessToken;
  }

  const inFlight = refreshing.get(accountId);
  if (inFlight) return inFlight;

  const pending = refresh(accountId, credentials.refreshToken).finally(() => {
    refreshing.delete(accountId);
  });
  refreshing.set(accountId, pending);
  return pending;
}

/** Clears the cached access token so the next call forces a refresh. */
export async function invalidateAccessToken(accountId: string): Promise<void> {
  await execute(
    'UPDATE oauth_credentials SET access_token_enc = NULL, access_token_expires_at = NULL WHERE account_id = ?',
    [accountId],
  );
}

export async function deleteCredentials(accountId: string): Promise<string | null> {
  const credentials = await loadCredentials(accountId).catch(() => null);
  await query('DELETE FROM oauth_credentials WHERE account_id = ?', [accountId]);
  return credentials?.refreshToken ?? null;
}
