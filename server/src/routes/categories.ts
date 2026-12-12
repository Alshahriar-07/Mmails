import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/async-handler';
import { requireAccount } from '../middleware/auth';
import { parseInput } from '../lib/validate';
import { CATEGORIES } from '../lib/types';
import { explainThread, moveThreadCategory, undoCorrection } from '../services/category-service';
import { applyRulesToExisting } from '../services/category-service';

export const categoriesRouter = Router();
categoriesRouter.use(requireAccount);

const moveSchema = z.object({
  threadId: z.string().uuid(),
  category: z.enum(CATEGORIES),
  scope: z.enum(['thread', 'message', 'sender', 'domain']).default('thread'),
  gmailMessageId: z.string().max(64).nullish(),
  createRule: z.boolean().optional(),
  acknowledgeSecurity: z.boolean().optional(),
  applyToExistingMail: z.boolean().optional(),
});

categoriesRouter.post(
  '/move',
  asyncHandler(async (req, res) => {
    const input = parseInput(moveSchema, req.body);
    const result = await moveThreadCategory({
      accountId: req.account!.id,
      userId: req.auth!.user.id,
      threadId: input.threadId,
      targetCategory: input.category,
      scope: input.scope,
      gmailMessageId: input.gmailMessageId,
      createRule: input.createRule,
      acknowledgeSecurity: input.acknowledgeSecurity,
      applyToExistingMail: input.applyToExistingMail,
    });

    if (input.applyToExistingMail) {
      await applyRulesToExisting(req.account!.id);
    }

    res.json(result);
  }),
);

const undoSchema = z.object({ overrideId: z.string().uuid() });
categoriesRouter.post(
  '/undo',
  asyncHandler(async (req, res) => {
    const { overrideId } = parseInput(undoSchema, req.body);
    await undoCorrection(req.account!.id, overrideId);
    res.json({ ok: true });
  }),
);

categoriesRouter.get(
  '/why/:threadId',
  asyncHandler(async (req, res) => {
    res.json(await explainThread(req.account!.id, req.params.threadId!));
  }),
);
