import type { RowDataPacket } from 'mysql2';
import { config } from '../config/env';
import { execute, query } from '../db/pool';
import { detectOtp, shouldPopupOtp } from './otp';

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

interface OtpMessageRow extends RowDataPacket {
  gmail_message_id: string;
  thread_id: string;
  gmail_thread_id: string;
  from_name: string | null;
  from_email: string | null;
  subject: string | null;
  snippet: string | null;
  internal_date: Date;
}

/**
 * Returns high-confidence codes received inside the recent window. Codes are
 * extracted from stored snippets in memory on every call and are never written
 * to the database, logs or analytics.
 */
export async function getRecentOtps(
  accountId: string,
  options: { windowMinutes: number; popupEnabled: boolean; suppressAfterDismiss: boolean },
): Promise<RecentOtp[]> {
  if (!options.popupEnabled) return [];

  const windowMinutes = Math.min(60, Math.max(1, options.windowMinutes || config.otp.recentWindowMinutes));
  const rows = await query<OtpMessageRow>(
    `SELECT m.gmail_message_id, m.thread_id, m.gmail_thread_id, m.from_name, m.from_email, m.subject,
            m.snippet, m.internal_date
     FROM mail_messages m
     LEFT JOIN otp_dismissals d
       ON d.account_id = m.account_id AND d.gmail_message_id = m.gmail_message_id
     WHERE m.account_id = ?
       AND m.category = 'auth'
       AND m.internal_date >= (NOW(3) - INTERVAL ? MINUTE)
       AND m.internal_date <= NOW(3)
       AND d.gmail_message_id IS NULL
     ORDER BY m.internal_date DESC
     LIMIT 25`,
    [accountId, windowMinutes],
  );

  const results: RecentOtp[] = [];
  const seenCodes = new Set<string>();

  for (const row of rows) {
    const detection = detectOtp({
      fromName: row.from_name,
      fromEmail: row.from_email,
      subject: row.subject,
      snippet: row.snippet,
    });
    if (!shouldPopupOtp(detection)) continue;

    const dedupeKey = `${detection.code}:${detection.issuer ?? ''}`;
    if (seenCodes.has(dedupeKey)) continue;
    seenCodes.add(dedupeKey);

    results.push({
      messageId: row.gmail_message_id,
      threadId: row.thread_id,
      gmailThreadId: row.gmail_thread_id,
      issuer: detection.issuer ?? row.from_name ?? row.from_email ?? 'Unknown sender',
      code: detection.code,
      confidence: 'high',
      receivedAt: new Date(row.internal_date).toISOString(),
      expiresInMinutes: detection.expiresInMinutes,
      subject: row.subject,
    });
  }

  return results;
}

/** Dismissal suppression persists only the message id, never the code. */
export async function dismissOtp(accountId: string, gmailMessageId: string): Promise<void> {
  await execute(
    `INSERT INTO otp_dismissals (account_id, gmail_message_id) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE dismissed_at = NOW(3)`,
    [accountId, gmailMessageId],
  );
}
