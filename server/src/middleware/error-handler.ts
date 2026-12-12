import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../lib/errors';
import { logger } from '../lib/logger';
import { GmailApiError } from '../services/gmail/client';

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new ApiError(404, 'not_found', `No API route matches ${req.method} ${req.path}.`));
}

export function errorHandler(error: unknown, req: Request, res: Response, _next: NextFunction): void {
  let apiError: ApiError;

  if (error instanceof ApiError) {
    apiError = error;
  } else if (error instanceof GmailApiError) {
    apiError = new ApiError(
      error.needsReauth ? 401 : error.status === 429 ? 429 : 502,
      error.needsReauth ? 'needs_reauth' : error.status === 429 ? 'gmail_quota' : 'gmail_unavailable',
      error.message,
      { retryable: error.retryable },
    );
  } else if (error instanceof SyntaxError && 'body' in error) {
    apiError = new ApiError(400, 'bad_request', 'The request body was not valid JSON.');
  } else {
    apiError = new ApiError(500, 'internal_error', 'Something went wrong on our side. Please try again.');
  }

  if (apiError.status >= 500) {
    logger.error('request_failed', {
      method: req.method,
      path: req.path,
      status: apiError.status,
      code: apiError.code,
      error: error instanceof Error ? error : String(error),
    });
  } else {
    logger.info('request_rejected', {
      method: req.method,
      path: req.path,
      status: apiError.status,
      code: apiError.code,
    });
  }

  res.status(apiError.status).json({
    error: {
      code: apiError.code,
      message: apiError.message,
      details: apiError.details ?? null,
      retryable: apiError.retryable,
    },
  });
}
