import { config } from '../config/env';

type Level = 'debug' | 'info' | 'warn' | 'error';

const SENSITIVE_KEYS = new Set([
  'body',
  'bodyhtml',
  'bodytext',
  'html',
  'text',
  'snippet',
  'raw',
  'code',
  'otp',
  'otpcode',
  'authorization',
  'cookie',
  'password',
  'token',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'secret',
  'clientsecret',
  'apikey',
  'encrypted',
]);

/**
 * OTP codes must never reach logs. Mask short digit runs (verification codes)
 * and anything that looks like a bearer token or JWT.
 */
export function redactSensitiveText(value: string): string {
  return value
    .replace(/\b\d{4,8}\b/g, '[redacted-code]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[redacted-jwt]');
}

function sanitize(meta: unknown, depth = 0): unknown {
  if (depth > 3) return '[depth-limit]';
  if (meta === null || meta === undefined) return meta;
  if (typeof meta === 'string') return redactSensitiveText(meta);
  if (typeof meta === 'number' || typeof meta === 'boolean') return meta;
  if (meta instanceof Error) {
    return { name: meta.name, message: redactSensitiveText(meta.message) };
  }
  if (Array.isArray(meta)) return meta.slice(0, 20).map((item) => sanitize(item, depth + 1));
  if (typeof meta === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(meta as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(key.toLowerCase().replace(/[_-]/g, ''))) {
        out[key] = '[redacted]';
      } else {
        out[key] = sanitize(value, depth + 1);
      }
    }
    return out;
  }
  return '[unserialisable]';
}

function write(level: Level, event: string, meta?: unknown): void {
  if (config.isTest && level === 'debug') return;
  const entry: Record<string, unknown> = {
    level,
    time: new Date().toISOString(),
    event,
  };
  if (meta !== undefined) entry.meta = sanitize(meta);

  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export const logger = {
  debug: (event: string, meta?: unknown) => write('debug', event, meta),
  info: (event: string, meta?: unknown) => write('info', event, meta),
  warn: (event: string, meta?: unknown) => write('warn', event, meta),
  error: (event: string, meta?: unknown) => write('error', event, meta),
};
