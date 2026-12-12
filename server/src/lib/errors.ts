export type ErrorCode =
  | 'bad_request'
  | 'validation_error'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'google_not_configured'
  | 'lan_oauth_not_configured'
  | 'oauth_failed'
  | 'gmail_quota'
  | 'gmail_unavailable'
  | 'needs_reauth'
  | 'send_unknown'
  | 'attachment_invalid'
  | 'internal_error';

export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly details?: unknown;
  readonly retryable: boolean;

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    options: { details?: unknown; retryable?: boolean; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = options.details;
    this.retryable = options.retryable ?? false;
  }

  static badRequest(message: string, details?: unknown): ApiError {
    return new ApiError(400, 'bad_request', message, { details });
  }
  static validation(details: unknown): ApiError {
    return new ApiError(400, 'validation_error', 'Some fields need attention.', { details });
  }
  static unauthorized(message = 'Sign in to continue.'): ApiError {
    return new ApiError(401, 'unauthorized', message);
  }
  static forbidden(message = 'You do not have access to this resource.'): ApiError {
    return new ApiError(403, 'forbidden', message);
  }
  static notFound(message = 'Not found.'): ApiError {
    return new ApiError(404, 'not_found', message);
  }
  static conflict(message: string): ApiError {
    return new ApiError(409, 'conflict', message);
  }
  static quota(message = 'Gmail is rate limiting requests right now.'): ApiError {
    return new ApiError(429, 'gmail_quota', message, { retryable: true });
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}
