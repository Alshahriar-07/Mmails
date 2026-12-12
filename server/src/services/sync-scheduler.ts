import type { RowDataPacket } from 'mysql2';
import { config } from '../config/env';
import { execute, query } from '../db/pool';
import { logger } from '../lib/logger';
import { cleanupExpiredSessions } from './sessions';
import { syncAccount } from './sync';

let syncTimer: NodeJS.Timeout | null = null;
let cleanupTimer: NodeJS.Timeout | null = null;

async function pollOnce(): Promise<void> {
  try {
    const rows = await query<RowDataPacket & { id: string }>(
      `SELECT a.id
       FROM mail_accounts a
       JOIN sync_states s ON s.account_id = a.id
       LEFT JOIN user_settings us ON us.user_id = a.user_id
       WHERE a.status = 'connected'
         AND a.sync_enabled = 1
         AND COALESCE(us.sync_poll_enabled, 1) = 1
         AND (s.last_polled_at IS NULL OR s.last_polled_at < (NOW(3) - INTERVAL ? SECOND))
       ORDER BY COALESCE(s.last_polled_at, '1970-01-01') ASC
       LIMIT 3`,
      [Math.floor(config.gmail.pollIntervalMs / 1000)],
    );

    for (const row of rows) {
      try {
        await syncAccount(row.id, 'auto');
      } catch (error) {
        // Mark polled so a failing account does not hot-loop; the error is stored by the sync layer.
        await execute('UPDATE sync_states SET last_polled_at = NOW(3) WHERE account_id = ?', [row.id]).catch(
          () => undefined,
        );
        logger.warn('background_sync_failed', { accountId: row.id, error });
      }
    }
  } catch (error) {
    logger.warn('sync_scheduler_tick_failed', { error });
  }
}

export function startSyncScheduler(): () => void {
  if (!config.gmail.pollEnabled) {
    logger.info('sync_scheduler_disabled');
    return () => undefined;
  }

  const interval = config.gmail.pollIntervalMs;
  syncTimer = setInterval(() => {
    void pollOnce();
  }, interval);
  syncTimer.unref();

  const kickoff = setTimeout(() => {
    void pollOnce();
  }, 5_000);
  kickoff.unref();

  cleanupTimer = setInterval(
    () => {
      void cleanupExpiredSessions().catch((error) => logger.warn('session_cleanup_failed', { error }));
    },
    60 * 60 * 1000,
  );
  cleanupTimer.unref();

  logger.info('sync_scheduler_started', { intervalMs: interval });
  return () => {
    if (syncTimer) clearInterval(syncTimer);
    if (cleanupTimer) clearInterval(cleanupTimer);
    syncTimer = null;
    cleanupTimer = null;
  };
}
