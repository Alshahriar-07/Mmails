import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/async-handler';
import { requireAccount } from '../middleware/auth';
import { parseInput } from '../lib/validate';
import { UPDATE_KINDS } from '../lib/types';
import { listThreads, toggleSaved } from '../services/messages';
import { getSettings } from '../services/settings';

export const updatesRouter = Router();
updatesRouter.use(requireAccount);

const updatesQuery = z.object({
  kind: z.enum(UPDATE_KINDS).optional(),
  page: z.coerce.number().int().min(1).max(500).optional(),
});

updatesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = parseInput(updatesQuery, req.query);
    const settings = await getSettings(req.auth!.user.id);
    const result = await listThreads(req.account!.id, req.auth!.user.id, {
      updateKind: query.kind,
      updatesOnly: !query.kind,
      page: query.page,
      pageSize: Math.min(50, settings.pageSize),
    });
    res.json(result);
  }),
);

export const savedRouter = Router();
savedRouter.use(requireAccount);

savedRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const settings = await getSettings(req.auth!.user.id);
    const page = Number.parseInt(String(req.query.page ?? '1'), 10) || 1;
    const result = await listThreads(req.account!.id, req.auth!.user.id, {
      savedOnly: true,
      page,
      pageSize: Math.min(50, settings.pageSize),
    });
    res.json(result);
  }),
);

savedRouter.post(
  '/:threadId/toggle',
  asyncHandler(async (req, res) => {
    const result = await toggleSaved(req.account!.id, req.auth!.user.id, req.params.threadId!);
    res.json(result);
  }),
);
