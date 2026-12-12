import { Router } from 'express';
import type { RowDataPacket } from 'mysql2';
import { config } from '../config/env';
import { queryOne } from '../db/pool';
import { isGoogleConfigured } from '../services/google-oauth';
import { getSettings } from '../services/settings';
import { requireAuth } from '../middleware/auth';

export const meRouter = Router();

interface SyncRow extends RowDataPacket {
  history_id: string | null;
  initial_sync_completed_at: Date | null;
  last_sync_started_at: Date | null;
  last_sync_completed_at: Date | null;
  last_sync_error: string | null;
  sync_status: 'idle' | 'syncing' | 'error' | 'needs_reauth';
  oldest_message_at: Date | null;
  older_sync_exhausted: number;
}

meRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const auth = req.auth!;
    const account = req.account ?? null;
    const settings = await getSettings(auth.user.id);

    let sync = null;
    if (account) {
      const row = await queryOne<SyncRow>(
        `SELECT history_id, initial_sync_completed_at, last_sync_started_at, last_sync_completed_at,
                last_sync_error, sync_status, oldest_message_at, older_sync_exhausted
         FROM sync_states WHERE account_id = ?`,
        [account.id],
      );
      sync = row
        ? {
            historyId: row.history_id,
            initialSyncCompletedAt: row.initial_sync_completed_at,
            lastSyncStartedAt: row.last_sync_started_at,
            lastSyncCompletedAt: row.last_sync_completed_at,
            lastError: row.last_sync_error,
            status: row.sync_status,
            oldestMessageAt: row.oldest_message_at,
            olderSyncExhausted: Boolean(row.older_sync_exhausted),
          }
        : null;
    }

    res.json({
      user: auth.user,
      account,
      settings,
      sync,
      meta: {
        version: config.version,
        publisher: 'Eagox Studio',
        creator: 'Md Al Shahriar Sowan',
        googleConfigured: isGoogleConfigured(),
        pollIntervalMs: config.gmail.pollIntervalMs,
        otpWindowMinutes: config.otp.recentWindowMinutes,
        maxAttachmentBytes: config.attachments.maxBytes,
      },
    });
  } catch (error) {
    next(error);
  }
});
