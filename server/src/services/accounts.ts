import crypto from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import { execute, queryOne, withTransaction } from '../db/pool';
import { ApiError } from '../lib/errors';
import { logger } from '../lib/logger';
import type { GoogleUserInfo } from './google-oauth';
import { ensureSettings } from './settings';

export interface MailAccount {
  id: string;
  userId: string;
  email: string;
  googleSub: string;
  displayName: string | null;
  avatarUrl: string | null;
  status: 'connected' | 'needs_reauth' | 'disconnected' | 'error';
  syncEnabled: boolean;
}

export interface AppUser {
  id: string;
  email: string;
  name: string | null;
  pictureUrl: string | null;
}

interface AccountRow extends RowDataPacket {
  id: string;
  user_id: string;
  email: string;
  google_sub: string;
  display_name: string | null;
  avatar_url: string | null;
  status: MailAccount['status'];
  sync_enabled: number;
}

interface UserRow extends RowDataPacket {
  id: string;
  email: string;
  name: string | null;
  picture_url: string | null;
}

export function rowToUser(row: UserRow): AppUser {
  return { id: row.id, email: row.email, name: row.name, pictureUrl: row.picture_url };
}

export function rowToAccount(row: AccountRow): MailAccount {
  return {
    id: row.id,
    userId: row.user_id,
    email: row.email,
    googleSub: row.google_sub,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    status: row.status,
    syncEnabled: Boolean(row.sync_enabled),
  };
}

export async function findUserById(userId: string): Promise<AppUser | null> {
  const row = await queryOne<UserRow>('SELECT id, email, name, picture_url FROM users WHERE id = ?', [userId]);
  return row ? rowToUser(row) : null;
}

export async function findAccountForUser(userId: string): Promise<MailAccount | null> {
  const row = await queryOne<AccountRow>(
    `SELECT id, user_id, email, google_sub, display_name, avatar_url, status, sync_enabled
     FROM mail_accounts
     WHERE user_id = ? AND status <> 'disconnected'
     ORDER BY created_at ASC LIMIT 1`,
    [userId],
  );
  return row ? rowToAccount(row) : null;
}

/**
 * Creates or refreshes the Mmails user + Gmail account after a successful
 * Google sign-in. Never stores Google passwords; tokens live encrypted in
 * oauth_credentials (written by the auth route through storeTokens).
 */
export async function upsertGoogleAccount(userInfo: GoogleUserInfo): Promise<{ user: AppUser; account: MailAccount }> {
  const result = await withTransaction(async (conn) => {
    const [existingUsers] = await conn.query<UserRow[]>(
      'SELECT id, email, name, picture_url FROM users WHERE google_sub = ? OR email = ? LIMIT 1 FOR UPDATE',
      [userInfo.sub, userInfo.email],
    );

    let userId: string;
    if (existingUsers[0]) {
      userId = existingUsers[0].id;
      await conn.execute(
        'UPDATE users SET google_sub = ?, email = ?, name = ?, picture_url = ? WHERE id = ?',
        [userInfo.sub, userInfo.email, userInfo.name ?? null, userInfo.picture ?? null, userId],
      );
    } else {
      userId = crypto.randomUUID();
      await conn.execute(
        'INSERT INTO users (id, google_sub, email, name, picture_url) VALUES (?, ?, ?, ?, ?)',
        [userId, userInfo.sub, userInfo.email, userInfo.name ?? null, userInfo.picture ?? null],
      );
    }

    const [accountRows] = await conn.query<AccountRow[]>(
      `SELECT id, user_id, email, google_sub, display_name, avatar_url, status, sync_enabled
       FROM mail_accounts WHERE user_id = ? AND email = ? LIMIT 1 FOR UPDATE`,
      [userId, userInfo.email],
    );

    let accountId: string;
    if (accountRows[0]) {
      accountId = accountRows[0].id;
      await conn.execute(
        `UPDATE mail_accounts
         SET google_sub = ?, display_name = ?, avatar_url = ?, status = 'connected', sync_enabled = 1
         WHERE id = ?`,
        [userInfo.sub, userInfo.name ?? null, userInfo.picture ?? null, accountId],
      );
    } else {
      accountId = crypto.randomUUID();
      await conn.execute(
        `INSERT INTO mail_accounts (id, user_id, provider, email, google_sub, display_name, avatar_url, status)
         VALUES (?, ?, 'gmail', ?, ?, ?, ?, 'connected')`,
        [accountId, userId, userInfo.email, userInfo.sub, userInfo.name ?? null, userInfo.picture ?? null],
      );
      await conn.execute('INSERT INTO sync_states (account_id) VALUES (?)', [accountId]);
    }

    return { userId, accountId };
  });

  await ensureSettings(result.userId);

  const user = await findUserById(result.userId);
  const accountRow = await queryOne<AccountRow>(
    `SELECT id, user_id, email, google_sub, display_name, avatar_url, status, sync_enabled
     FROM mail_accounts WHERE id = ?`,
    [result.accountId],
  );
  if (!user || !accountRow) throw new ApiError(500, 'internal_error', 'Could not create the account.');
  return { user, account: rowToAccount(accountRow) };
}

export async function setAccountStatus(accountId: string, status: MailAccount['status']): Promise<void> {
  await execute('UPDATE mail_accounts SET status = ? WHERE id = ?', [status, accountId]);
}

export async function disconnectAccount(accountId: string): Promise<void> {
  await execute(`UPDATE mail_accounts SET status = 'disconnected', sync_enabled = 0 WHERE id = ?`, [accountId]);
  logger.info('account_disconnected', { accountId });
}
