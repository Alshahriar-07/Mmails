import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/async-handler';
import { requireAccount } from '../middleware/auth';
import { rateLimit } from '../middleware/rate-limit';
import { parseInput } from '../lib/validate';
import { emailAddress } from '../lib/validate';
import { GmailClient } from '../services/gmail/client';
import { saveDraft, sendEmail } from '../services/send';

export const composeRouter = Router();
composeRouter.use(requireAccount);

const attachmentSchema = z.object({
  filename: z.string().min(1).max(200),
  mimeType: z.string().min(1).max(200).default('application/octet-stream'),
  data: z.string().min(1).max(28 * 1024 * 1024),
});

const composeSchema = z.object({
  to: z.array(emailAddress).max(50).default([]),
  cc: z.array(emailAddress).max(50).default([]),
  bcc: z.array(emailAddress).max(50).default([]),
  subject: z.string().max(998).default(''),
  body: z.string().max(500_000).default(''),
  attachments: z.array(attachmentSchema).max(10).default([]),
  threadId: z.string().max(64).nullish(),
  inReplyTo: z.string().max(998).nullish(),
  references: z.array(z.string().max(998)).max(20).nullish(),
});

const draftSchema = composeSchema.extend({
  draftId: z.string().max(200).nullish(),
});

composeRouter.post(
  '/drafts',
  rateLimit({ windowMs: 60_000, max: 120, prefix: 'draft', keyGenerator: (req) => req.account?.id ?? 'unknown' }),
  asyncHandler(async (req, res) => {
    const input = parseInput(draftSchema, req.body);
    const result = await saveDraft(req.account!, input, input.draftId);
    res.json(result);
  }),
);

composeRouter.delete(
  '/drafts/:draftId',
  asyncHandler(async (req, res) => {
    const client = new GmailClient(req.account!.id);
    await client.deleteDraft(req.params.draftId!);
    res.json({ ok: true });
  }),
);

const sendSchema = composeSchema.extend({
  idempotencyKey: z.string().min(8).max(80),
  draftId: z.string().max(200).nullish(),
});

composeRouter.post(
  '/send',
  rateLimit({ windowMs: 60_000, max: 20, prefix: 'send', keyGenerator: (req) => req.account?.id ?? 'unknown' }),
  asyncHandler(async (req, res) => {
    const input = parseInput(sendSchema, req.body);
    const result = await sendEmail(req.account!, input);
    res.json(result);
  }),
);
