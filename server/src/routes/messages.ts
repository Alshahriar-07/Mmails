import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../middleware/async-handler';
import { requireAccount } from '../middleware/auth';
import { parseInput } from '../lib/validate';
import { getSettings } from '../services/settings';
import {
  downloadAttachment,
  getThreadDetail,
  getUnreadCounts,
  listThreads,
  setArchived,
  setReadState,
  setStarred,
  setTrashed,
} from '../services/messages';
import type { Category, UpdateKind } from '../lib/types';

export const messagesRouter = Router();

messagesRouter.use(requireAccount);

const listQuerySchema = z.object({
  category: z.enum(['inbox', 'auth', 'channels', 'github', 'others']).optional(),
  updateKind: z.enum(['social', 'promotions', 'newsletters']).optional(),
  unreadOnly: z.enum(['1', '0', 'true', 'false']).optional(),
  includeArchived: z.enum(['1', '0', 'true', 'false']).optional(),
  starred: z.enum(['1', '0', 'true', 'false']).optional(),
  sent: z.enum(['1', '0', 'true', 'false']).optional(),
  page: z.coerce.number().int().min(1).max(1000).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

messagesRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const query = parseInput(listQuerySchema, req.query);
    const account = req.account!;
    const settings = await getSettings(req.auth!.user.id);
    const result = await listThreads(account.id, req.auth!.user.id, {
      category: query.category as Category | undefined,
      updateKind: query.updateKind as UpdateKind | undefined,
      unreadOnly: query.unreadOnly === '1' || query.unreadOnly === 'true',
      includeArchived:
        query.includeArchived === '1' ||
        query.includeArchived === 'true' ||
        query.starred === '1' ||
        query.starred === 'true' ||
        query.sent === '1' ||
        query.sent === 'true',
      starredOnly: query.starred === '1' || query.starred === 'true',
      sentOnly: query.sent === '1' || query.sent === 'true',
      page: query.page,
      pageSize: query.pageSize ?? settings.pageSize,
    });
    res.json(result);
  }),
);

messagesRouter.get(
  '/counts',
  asyncHandler(async (req, res) => {
    const account = req.account!;
    const counts = await getUnreadCounts(account.id);
    res.json({ counts });
  }),
);

messagesRouter.get(
  '/:threadId',
  asyncHandler(async (req, res) => {
    const account = req.account!;
    const settings = await getSettings(req.auth!.user.id);
    const allowImagesParam = req.query.allowImages === '1';
    const allowRemoteImages =
      settings.remoteImages === 'allow' || (settings.remoteImages === 'ask' && allowImagesParam);

    const detail = await getThreadDetail(account.id, req.params.threadId!, {
      allowRemoteImages,
      userId: req.auth!.user.id,
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({ ...detail, imagesAllowed: allowRemoteImages, remoteImagePolicy: settings.remoteImages });
  }),
);

const readSchema = z.object({ unread: z.boolean() });
messagesRouter.post(
  '/:threadId/read',
  asyncHandler(async (req, res) => {
    const { unread } = parseInput(readSchema, req.body);
    await setReadState(req.account!.id, req.params.threadId!, unread);
    res.json({ ok: true, unread });
  }),
);

const archiveSchema = z.object({ archived: z.boolean() });
messagesRouter.post(
  '/:threadId/archive',
  asyncHandler(async (req, res) => {
    const { archived } = parseInput(archiveSchema, req.body);
    await setArchived(req.account!.id, req.params.threadId!, archived);
    res.json({ ok: true, archived });
  }),
);

const starSchema = z.object({ starred: z.boolean() });
messagesRouter.post(
  '/:threadId/star',
  asyncHandler(async (req, res) => {
    const { starred } = parseInput(starSchema, req.body);
    await setStarred(req.account!.id, req.params.threadId!, starred);
    res.json({ ok: true, starred });
  }),
);

messagesRouter.post(
  '/:threadId/trash',
  asyncHandler(async (req, res) => {
    await setTrashed(req.account!.id, req.params.threadId!, true);
    res.json({ ok: true, trashed: true });
  }),
);

messagesRouter.post(
  '/:threadId/untrash',
  asyncHandler(async (req, res) => {
    await setTrashed(req.account!.id, req.params.threadId!, false);
    res.json({ ok: true, trashed: false });
  }),
);

messagesRouter.get(
  '/:threadId/attachments/:gmailMessageId/:attachmentId',
  asyncHandler(async (req, res) => {
    const { buffer, filename, mimeType } = await downloadAttachment(
      req.account!.id,
      req.params.threadId!,
      req.params.gmailMessageId!,
      req.params.attachmentId!,
    );

    const asciiName = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
    res.setHeader('Content-Type', /^[\w.+-]+\/[\w.+-]+$/.test(mimeType) ? mimeType : 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    );
    res.setHeader('Content-Length', String(buffer.length));
    res.end(buffer);
  }),
);
