import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/async-handler';
import { requireAuth } from '../middleware/auth';
import { parseInput } from '../lib/validate';
import { CATEGORIES } from '../lib/types';
import { ACCENTS, getSettings, resetSettings, updateSettings, type UserSettings } from '../services/settings';

export const settingsRouter = Router();
settingsRouter.use(requireAuth);

const categoryEnum = z.enum(CATEGORIES);
const orderRefinement = (values: string[]) => new Set(values).size === values.length;

const settingsPatchSchema = z
  .object({
    theme: z.enum(['light', 'dark', 'system']).optional(),
    accent: z.enum(ACCENTS).optional(),
    textSize: z.enum(['small', 'default', 'large']).optional(),
    density: z.enum(['comfortable', 'compact']).optional(),
    pageSize: z.number().int().min(5).max(100).optional(),
    defaultCategory: categoryEnum.optional(),
    categoryOrder: z.array(categoryEnum).length(CATEGORIES.length).refine(orderRefinement, 'Each category must appear once').optional(),
    categoryVisibility: z.record(categoryEnum, z.boolean()).optional(),
    senderGrouping: z.boolean().optional(),
    showUnreadCounts: z.boolean().optional(),
    otpPopupEnabled: z.boolean().optional(),
    otpWindowMinutes: z.number().int().min(1).max(60).optional(),
    otpCopyConfirmation: z.boolean().optional(),
    otpSuppressMinutes: z.number().int().min(1).max(1440).optional(),
    remoteImages: z.enum(['block', 'ask', 'allow']).optional(),
    notificationsInApp: z.boolean().optional(),
    notificationsBrowser: z.boolean().optional(),
    notificationsCategories: z.array(categoryEnum).max(CATEGORIES.length).optional(),
    analyticsEnabled: z.boolean().optional(),
    syncPollEnabled: z.boolean().optional(),
    reducedMotion: z.boolean().optional(),
  })
  .strict();

settingsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ settings: await getSettings(req.auth!.user.id) });
  }),
);

settingsRouter.patch(
  '/',
  asyncHandler(async (req, res) => {
    const patch = parseInput(settingsPatchSchema, req.body);
    const settings = await updateSettings(req.auth!.user.id, patch as Partial<UserSettings>);
    res.json({ settings });
  }),
);

settingsRouter.post(
  '/reset',
  asyncHandler(async (req, res) => {
    res.json({ settings: await resetSettings(req.auth!.user.id) });
  }),
);
