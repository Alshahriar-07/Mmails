import crypto from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import { config } from '../config/env';
import { execute, queryOne } from '../db/pool';
import { hashToken, randomToken } from '../lib/crypto';

interface SessionRow extends RowDataPacket {
  id: string;
  user_id: string;
  expires_at: Date;
}

export const SESSION_COOKIE = config.session.cookieName;

export async function createSession(
  userId: string,
  meta: { userAgent?: string | null; ip?: string | null },
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken(32);
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + config.session.ttlDays * 24 * 60 * 60 * 1000);

  await execute(
    `INSERT INTO sessions (id, user_id, token_hash, user_agent, ip_hash, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      id,
      userId,
      hashToken(token),
      (meta.userAgent ?? '').slice(0, 255) || null,
      meta.ip ? hashToken(meta.ip) : null,
      expiresAt,
    ],
  );

  return { token, expiresAt };
}

export async function getSessionUserId(token: string): Promise<string | null> {
  if (!token || token.length < 20) return null;
  const row = await queryOne<SessionRow>(
    'SELECT id, user_id, expires_at FROM sessions WHERE token_hash = ? LIMIT 1',
    [hashToken(token)],
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await execute('DELETE FROM sessions WHERE id = ?', [row.id]);
    return null;
  }
  return row.user_id;
}

export async function touchSession(token: string): Promise<void> {
  await execute('UPDATE sessions SET last_seen_at = NOW(3) WHERE token_hash = ?', [hashToken(token)]);
}

export async function destroySession(token: string): Promise<void> {
  if (!token) return;
  await execute('DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)]);
}

export async function destroyUserSessions(userId: string, exceptToken?: string): Promise<void> {
  if (exceptToken) {
    await execute('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', [userId, hashToken(exceptToken)]);
  } else {
    await execute('DELETE FROM sessions WHERE user_id = ?', [userId]);
  }
}

export async function cleanupExpiredSessions(): Promise<void> {
  await execute('DELETE FROM sessions WHERE expires_at <= NOW(3)');
  await execute('DELETE FROM oauth_states WHERE expires_at <= NOW(3)');
  await execute('DELETE FROM oauth_handoffs WHERE expires_at <= NOW(3)');
}

export function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    secure: config.session.cookieSecure || config.isProduction,
    sameSite: 'lax' as const,
    path: '/',
    expires: expiresAt,
  };
}
