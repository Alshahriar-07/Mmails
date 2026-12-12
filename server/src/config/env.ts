import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dotenv from 'dotenv';
import { z } from 'zod';

// One canonical env file: server/.env, falling back to the repository root.
// The cwd is not consulted so starting the API from any directory is predictable.
// Values already present in process.env (deployment secrets) always win.
const serverEnvPath = path.resolve(__dirname, '../../.env');
const rootEnvPath = path.resolve(__dirname, '../../../.env');
const envPath = fs.existsSync(serverEnvPath) ? serverEnvPath : rootEnvPath;
if (fs.existsSync(envPath)) dotenv.config({ path: envPath });

const booleanString = z
  .union([z.boolean(), z.string()])
  .transform((value) => {
    if (typeof value === 'boolean') return value;
    return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().max(65535).default(4000),
  APP_ORIGIN: z.string().url().default('http://localhost:5173'),
  API_PUBLIC_URL: z.string().url().default('http://localhost:4000'),
  // Extra browser origins allowed to call the API, comma separated.
  CORS_ALLOWED_ORIGINS: z.string().default(''),
  // Backwards-compatible alias for older env files.
  ALLOWED_ORIGINS: z.string().default(''),
  // Optional fixed browser origin to land on after sign-in (must be allow-listed).
  OAUTH_SUCCESS_REDIRECT: z.string().url().or(z.literal('')).default(''),

  DB_HOST: z.string().min(1).default('127.0.0.1'),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().min(1).default('root'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().min(1).default('mmails'),
  DB_CONNECTION_LIMIT: z.coerce.number().int().min(1).max(50).default(10),

  GOOGLE_CLIENT_ID: z.string().default(''),
  GOOGLE_CLIENT_SECRET: z.string().default(''),
  GOOGLE_REDIRECT_URI: z.string().url().default('http://localhost:4000/api/auth/google/callback'),

  TOKEN_ENCRYPTION_KEY: z.string().default(''),

  SESSION_COOKIE_NAME: z.string().min(1).default('mmails_session'),
  SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  SESSION_COOKIE_SECURE: booleanString.default(false),

  GMAIL_POLL_INTERVAL_MS: z.coerce.number().int().min(5000).max(600000).default(30000),
  GMAIL_POLL_ENABLED: booleanString.default(true),
  OTP_RECENT_WINDOW_MINUTES: z.coerce.number().int().min(1).max(60).default(5),
  MAX_ATTACHMENT_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  JSON_BODY_LIMIT: z.string().default('40mb'),
  DATABASE_URL: z.string().trim().default(''),
  DATABASE_SSL: booleanString.default(true),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n  ');
  // Never print values — only field names and messages.
  throw new Error(`Invalid Mmails environment configuration:\n  ${issues}`);
}

const env = parsed.data;
const isProduction = env.NODE_ENV === 'production';
const googleConfigured = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

function isPlaceholderConnectionPart(value: string): boolean {
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    // URL parsing below reports malformed connection strings without exposing them.
  }
  const normalized = decoded.trim().toLowerCase();
  return normalized === 'pooler_host'
    || /^(?:<[^>]*>|(?:your|replace|placeholder|example)(?:[-_.].*)?|host|hostname|username|password|db_name|database_name)$/.test(normalized);
}

export function validateProductionEnvironment(values: NodeJS.ProcessEnv): void {
  const production = values.NODE_ENV === 'production';
  const errors: string[] = [];

  if (production) {
    const missing = [
      ['DATABASE_URL', values.DATABASE_URL],
      ['GOOGLE_CLIENT_ID', values.GOOGLE_CLIENT_ID],
      ['GOOGLE_CLIENT_SECRET', values.GOOGLE_CLIENT_SECRET],
      ['GOOGLE_REDIRECT_URI', values.GOOGLE_REDIRECT_URI],
      ['TOKEN_ENCRYPTION_KEY', values.TOKEN_ENCRYPTION_KEY],
    ].filter(([, value]) => !value?.trim()).map(([name]) => name);
    if (missing.length > 0) {
      errors.push(`missing required production environment variables: ${missing.join(', ')}`);
    }
  }

  const databaseUrl = values.DATABASE_URL?.trim();
  if (databaseUrl) {
    let parsedUrl: URL | undefined;
    try {
      parsedUrl = new URL(databaseUrl);
    } catch {
      errors.push('DATABASE_URL must be a PostgreSQL connection URI from the Supabase Session Pooler.');
    }

    if (parsedUrl) {
      const databaseName = parsedUrl.pathname.replace(/^\/+/, '');
      const parts = [parsedUrl.hostname, parsedUrl.username, parsedUrl.password, databaseName];
      if (!['postgres:', 'postgresql:'].includes(parsedUrl.protocol)
        || parts.some((part) => !part || isPlaceholderConnectionPart(part))) {
        errors.push(
          'DATABASE_URL must contain complete PostgreSQL connection details from the Supabase Session Pooler; placeholder values are not allowed.',
        );
      }
    }
  }

  const databaseSsl = values.DATABASE_SSL?.trim().toLowerCase();
  if (production && databaseSsl !== undefined && !['1', 'true', 'yes', 'on'].includes(databaseSsl)) {
    errors.push('DATABASE_SSL must be true in production.');
  }

  if (errors.length > 0) {
    throw new Error(errors.join('; '));
  }
}

validateProductionEnvironment(process.env);

function resolveEncryptionKey(): Buffer {
  if (env.TOKEN_ENCRYPTION_KEY) {
    const key = Buffer.from(env.TOKEN_ENCRYPTION_KEY, 'base64');
    if (key.length !== 32) {
      throw new Error(
        'TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes. Generate one with: openssl rand -base64 32',
      );
    }
    return key;
  }

  if (isProduction || googleConfigured) {
    throw new Error(
      'TOKEN_ENCRYPTION_KEY is required to store Gmail credentials. Generate one with: openssl rand -base64 32',
    );
  }

  // Development-only fallback so the API can boot before Google is configured.
  return crypto.createHash('sha256').update('mmails-development-only-key').digest();
}

export const config = {
  env: env.NODE_ENV,
  isProduction,
  isTest: env.NODE_ENV === 'test',
  host: env.HOST,
  port: env.PORT,
  appOrigin: env.APP_ORIGIN.replace(/\/$/, ''),
  apiPublicUrl: env.API_PUBLIC_URL.replace(/\/$/, ''),
  allowedOrigins: (env.CORS_ALLOWED_ORIGINS || env.ALLOWED_ORIGINS)
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean),
  version: '1.0.0',
  db: {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    connectionLimit: env.DB_CONNECTION_LIMIT,
  },
  google: {
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: env.GOOGLE_REDIRECT_URI.replace(/\/$/, ''),
    configured: googleConfigured,
  },
  oauthSuccessRedirect: env.OAUTH_SUCCESS_REDIRECT.replace(/\/$/, ''),
  session: {
    cookieName: env.SESSION_COOKIE_NAME,
    ttlDays: env.SESSION_TTL_DAYS,
    cookieSecure: env.SESSION_COOKIE_SECURE,
  },
  gmail: {
    pollIntervalMs: env.GMAIL_POLL_INTERVAL_MS,
    pollEnabled: env.GMAIL_POLL_ENABLED,
  },
  otp: {
    recentWindowMinutes: env.OTP_RECENT_WINDOW_MINUTES,
  },
  attachments: {
    maxBytes: env.MAX_ATTACHMENT_BYTES,
  },
  jsonBodyLimit: env.JSON_BODY_LIMIT,
  encryptionKey: resolveEncryptionKey(),
  dbDialect: env.DATABASE_URL ? ('postgres' as const) : ('mysql' as const),
  databaseUrl: env.DATABASE_URL,
  databaseSsl: env.DATABASE_SSL,
} as const;

export type AppConfig = typeof config;

// A public (non-loopback) OAuth callback must be HTTPS: Google does not accept
// arbitrary private-LAN IP redirect URIs. Local development may stay on HTTP.
const callbackUrl = new URL(config.google.redirectUri);
const callbackIsLoopback = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(callbackUrl.hostname);
if (!callbackIsLoopback && callbackUrl.protocol !== 'https:') {
  throw new Error(
    'GOOGLE_REDIRECT_URI must use HTTPS when it points to a public host. Use a Cloudflare Tunnel or HTTPS domain for LAN sign-in.',
  );
}
