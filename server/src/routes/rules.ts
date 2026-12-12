import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/async-handler';
import { requireAccount } from '../middleware/auth';
import { parseInput } from '../lib/validate';
import { CATEGORIES, RULE_CONDITION_TYPES } from '../lib/types';
import {
  applyRule,
  createRule,
  deleteRule,
  listRules,
  reorderRules,
  testRule,
  updateRule,
} from '../services/rules';

export const rulesRouter = Router();
rulesRouter.use(requireAccount);

const conditionEnum = z.enum(RULE_CONDITION_TYPES);
const categoryEnum = z.enum(CATEGORIES);

const ruleSchema = z.object({
  name: z.string().trim().min(1, 'Give the rule a name').max(120),
  enabled: z.boolean().optional(),
  conditionType: conditionEnum,
  conditionValue: z.string().trim().min(1, 'Add a value to match').max(320),
  targetCategory: categoryEnum,
});

rulesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ rules: await listRules(req.account!.id) });
  }),
);

rulesRouter.post(
  '/',
  asyncHandler(async (req, res) => {
    const input = parseInput(ruleSchema, req.body);
    const rule = await createRule(req.account!.id, req.auth!.user.id, input);
    res.status(201).json({ rule });
  }),
);

const updateSchema = ruleSchema.partial();
rulesRouter.patch(
  '/:ruleId',
  asyncHandler(async (req, res) => {
    const input = parseInput(updateSchema, req.body);
    const rule = await updateRule(req.account!.id, req.params.ruleId!, input);
    res.json({ rule });
  }),
);

rulesRouter.delete(
  '/:ruleId',
  asyncHandler(async (req, res) => {
    await deleteRule(req.account!.id, req.params.ruleId!);
    res.json({ ok: true });
  }),
);

const reorderSchema = z.object({ orderedIds: z.array(z.string().uuid()).min(1) });
rulesRouter.post(
  '/reorder',
  asyncHandler(async (req, res) => {
    const { orderedIds } = parseInput(reorderSchema, req.body);
    res.json({ rules: await reorderRules(req.account!.id, orderedIds) });
  }),
);

const testSchema = z.object({
  conditionType: conditionEnum,
  conditionValue: z.string().trim().min(1).max(320),
  targetCategory: categoryEnum,
});
rulesRouter.post(
  '/test',
  asyncHandler(async (req, res) => {
    const input = parseInput(testSchema, req.body);
    res.json(await testRule(req.account!.id, input));
  }),
);

rulesRouter.post(
  '/:ruleId/apply',
  asyncHandler(async (req, res) => {
    const rule = await updateRule(req.account!.id, req.params.ruleId!, {});
    if (!rule) throw new Error('Rule not found');
    res.json(await applyRule(req.account!.id));
  }),
);
