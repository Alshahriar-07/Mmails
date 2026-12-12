import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../lib/errors';
import { isAllowedOrigin } from '../lib/origins';
import { config } from '../config/env';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isTrustedStateChange(method: string, origin: string | undefined, isProduction: boolean): boolean {
  if (SAFE_METHODS.has(method.toUpperCase())) return true;
  if (isProduction && !origin) return false;
  return true;
}

export function verifyOrigin(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method)) return next();

  const origin = req.headers.origin;
  if (!isTrustedStateChange(req.method, typeof origin === 'string' ? origin : undefined, config.isProduction)) {
    return next(new ApiError(403, 'forbidden', 'This request is missing an Origin header.'));
  }
  if (!origin) {
    // Same-origin navigations and server-to-server calls may omit Origin.
    return next();
  }

  if (!isAllowedOrigin(origin)) {
    return next(new ApiError(403, 'forbidden', 'This request came from an untrusted origin.'));
  }
  next();
}
