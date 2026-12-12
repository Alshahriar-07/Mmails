import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/async-handler';
import { requireAccount } from '../middleware/auth';
import { parseInput } from '../lib/validate';
import { dismissOtp, getRecentOtps } from '../services/otp-service';
import { getSettings } from '../services/settings';

export const otpRouter = Router();
otpRouter.use(requireAccount);

otpRouter.get(
  '/recent',
  asyncHandler(async (req, res) => {
    const settings = await getSettings(req.auth!.user.id);
    const items = await getRecentOtps(req.account!.id, {
      windowMinutes: settings.otpWindowMinutes,
      popupEnabled: settings.otpPopupEnabled,
      suppressAfterDismiss: settings.otpSuppressMinutes > 0,
    });

    // Codes are memory-only and must never be cached by intermediaries.
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.json({ items, windowMinutes: settings.otpWindowMinutes });
  }),
);

const dismissSchema = z.object({ messageId: z.string().min(1).max(64) });
otpRouter.post(
  '/dismiss',
  asyncHandler(async (req, res) => {
    const { messageId } = parseInput(dismissSchema, req.body);
    await dismissOtp(req.account!.id, messageId);
    res.json({ ok: true });
  }),
);
