import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../lib/errors';
import { findAccountForUser, findUserById } from '../services/accounts';
import { SESSION_COOKIE, getSessionUserId, touchSession } from '../services/sessions';

export async function attachAuthContext(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string' && token.length > 20) {
      const userId = await getSessionUserId(token);
      if (userId) {
        const user = await findUserById(userId);
        if (user) {
          req.auth = { user, sessionToken: token };
          await touchSession(token);
        }
      }
    }
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) return next(ApiError.unauthorized());
  next();
}

export async function attachAccount(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    // Anonymous requests continue; individual routes enforce auth via requireAuth.
    if (!req.auth) return next();
    const account = await findAccountForUser(req.auth.user.id);
    if (account) req.account = account;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireAccount(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) return next(ApiError.unauthorized());
  if (!req.account) {
    return next(
      new ApiError(409, 'conflict', 'Connect a Gmail account to use this feature.'),
    );
  }
  if (req.account.status === 'needs_reauth') {
    return next(
      new ApiError(401, 'needs_reauth', 'Gmail access expired. Reconnect your Gmail account to continue.'),
    );
  }
  next();
}
