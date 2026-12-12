import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/async-handler';
import { requireAccount } from '../middleware/auth';
import { rateLimit } from '../middleware/rate-limit';
import { parseInput } from '../lib/validate';
import { CATEGORIES } from '../lib/types';
import { searchMessages } from '../services/search';

export const searchRouter = Router();
searchRouter.use(requireAccount);

const searchSchema = z.object({
  q: z.string().trim().max(500).optional(),
  sender: z.string().trim().max(320).optional(),
  category: z.enum(CATEGORIES).optional(),
  unread: z.enum(['1', '0', 'true', 'false']).optional(),
  hasAttachment: z.enum(['1', '0', 'true', 'false']).optional(),
  after: z.string().max(10).optional(),
  before: z.string().max(10).optional(),
  pageToken: z.string().max(512).optional(),
});

searchRouter.get(
  '/',
  rateLimit({ windowMs: 60_000, max: 30, prefix: 'search', keyGenerator: (req) => req.account?.id ?? req.ip ?? 'unknown' }),
  asyncHandler(async (req, res) => {
    const input = parseInput(searchSchema, req.query);
    const result = await searchMessages(req.account!.id, req.auth!.user.id, {
      q: input.q,
      sender: input.sender,
      category: input.category,
      unreadOnly: input.unread === '1' || input.unread === 'true',
      hasAttachment: input.hasAttachment === '1' || input.hasAttachment === 'true',
      after: input.after,
      before: input.before,
      pageToken: input.pageToken,
    });
    res.json(result);
  }),
);
