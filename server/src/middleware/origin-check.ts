import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../lib/errors';
import { isAllowedOrigin } from '../lib/origins';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function verifyOrigin(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.headers.origin;
  if (!origin) {
    // Same-origin navigations and server-to-server calls may omit Origin.
    return next();
  }

  if (!isAllowedOrigin(origin)) {
    return next(new ApiError(403, 'forbidden', 'This request came from an untrusted origin.'));
  }
  next();
}
