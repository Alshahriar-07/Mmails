import type { RowDataPacket } from 'mysql2';
import { config } from '../config/env';
import { execute, query, tryAdvisoryLock } from '../db/pool';
import { logger } from '../lib/logger';
import { cleanupExpiredSessions } from './sessions';
import { syncAccount } from './sync';

let syncTimer: NodeJS.Timeout | null = null;
let cleanupTimer: NodeJS.Timeout | null = null;
const activePolls = new Set<Promise<void>>();

export function gmailPollerLockKey(): string {
  return 'mmails:gmail-poller';
}

export async function waitForActivePolls(active: Set<Promise<void>> = activePolls): Promise<void> {
  while (active.size > 0) {
    await Promise.allSettled([...active]);
  }
}

function runPollOnce(): void {
  const poll = pollOnce();
  activePolls.add(poll);
  void poll.finally(() => activePolls.delete(poll));
}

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

export function startSyncScheduler(): () => Promise<void> {
  if (!config.gmail.pollEnabled) {
    logger.info('sync_scheduler_disabled');
    return async () => undefined;
  }

  let stopped = false;
  let releaseLock: (() => Promise<void>) | null = null;

  const stop = async () => {
    stopped = true;
    if (syncTimer) clearInterval(syncTimer);
    if (cleanupTimer) clearInterval(cleanupTimer);
    syncTimer = null;
    cleanupTimer = null;
    await waitForActivePolls();
    if (releaseLock) await releaseLock();
  };

  const interval = config.gmail.pollIntervalMs;
  void (async () => {
    try {
      const lock = await tryAdvisoryLock(gmailPollerLockKey());
      if (!lock.acquired) {
        logger.info('sync_scheduler_not_active', { reason: 'another-instance-holds-lock' });
        return;
      }
      if (stopped) {
        await lock.release();
        return;
      }
      releaseLock = lock.release;
      syncTimer = setInterval(() => {
        runPollOnce();
      }, interval);
      syncTimer.unref();

      const kickoff = setTimeout(() => {
        runPollOnce();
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
    } catch (error) {
      logger.warn('sync_scheduler_lock_failed', { error });
    }
  })();

  return stop;
}
