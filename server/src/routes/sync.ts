import { Router } from 'express';
import { asyncHandler } from '../middleware/async-handler';
import { requireAccount } from '../middleware/auth';
import { rateLimit } from '../middleware/rate-limit';
import { getUnreadCounts } from '../services/messages';
import { getSyncState, isSyncing, syncAccount } from '../services/sync';

export const syncRouter = Router();
syncRouter.use(requireAccount);

const syncLimiter = rateLimit({
  windowMs: 60_000,
  max: 10,
  prefix: 'sync-now',
  keyGenerator: (req) => req.account?.id ?? req.ip ?? 'unknown',
});

syncRouter.post(
  '/',
  syncLimiter,
  asyncHandler(async (req, res) => {
    const result = await syncAccount(req.account!.id, 'auto');
    res.json(result);
  }),
);

syncRouter.post(
  '/older',
  syncLimiter,
  asyncHandler(async (req, res) => {
    const result = await syncAccount(req.account!.id, 'older');
    res.json(result);
  }),
);

syncRouter.get(
  '/status',
  asyncHandler(async (req, res) => {
    const account = req.account!;
    const state = await getSyncState(account.id);
    const counts = await getUnreadCounts(account.id);
    res.json({
      accountStatus: account.status,
      syncing: await isSyncing(account.id),
      sync: state
        ? {
            status: state.sync_status,
            historyId: state.history_id,
            initialSyncCompletedAt: state.initial_sync_completed_at,
            lastSyncStartedAt: state.last_sync_started_at,
            lastSyncCompletedAt: state.last_sync_completed_at,
            lastError: state.last_sync_error,
            oldestMessageAt: state.oldest_message_at,
            olderSyncExhausted: Boolean(state.older_sync_exhausted),
            initialInProgress: !state.initial_sync_completed_at,
          }
        : null,
      counts,
    });
  }),
);
