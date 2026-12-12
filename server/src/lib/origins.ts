import type { Request } from 'express';
import { config } from '../config/env';

export function normalizeOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

const configuredOrigins = new Set(
  [
    config.appOrigin,
    config.apiPublicUrl,
    config.oauthSuccessRedirect,
    config.google.redirectUri,
    ...config.allowedOrigins,
  ]
    .map((origin) => normalizeOrigin(origin))
    .filter((origin): origin is string => Boolean(origin)),
);

export function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
}

export function isLoopbackOrigin(origin: string): boolean {
  try {
    return isLoopbackHost(new URL(origin).hostname);
  } catch {
    return false;
  }
}

/** True when a public HTTPS callback is configured for LAN/remote sign-in. */
export function isPublicOAuthConfigured(): boolean {
  try {
    const url = new URL(config.google.redirectUri);
    return url.protocol === 'https:' && !isLoopbackHost(url.hostname);
  } catch {
    return false;
  }
}

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split('.').map((part) => Number.parseInt(part, 10));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

/**
 * Allowed browser origins are explicit. Development additionally accepts loopback
 * and private-LAN addresses so a phone on the same Wi-Fi can use the app without
 * weakening production CORS. Arbitrary public origins are never accepted.
 */
export function isAllowedOrigin(origin: string): boolean {
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  if (configuredOrigins.has(normalized)) return true;
  if (!config.isProduction) {
    const hostname = new URL(normalized).hostname;
    return isLoopbackHost(hostname) || isPrivateIpv4(hostname);
  }
  return false;
}

/**
 * The origin the browser is actually using. When the Vite proxy forwards the
 * request it preserves the Host header, so localhost and LAN clients each get a
 * matching OAuth callback host and cookie scope.
 */
export function requestWebOrigin(req: Request): string {
  const forwardedHost = req.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.get('host');
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const protocol =
    forwardedProto === 'https' || forwardedProto === 'http'
      ? forwardedProto
      : req.secure
        ? 'https'
        : 'http';

  if (host) {
    const candidate = normalizeOrigin(`${protocol}://${host}`);
    if (candidate && isAllowedOrigin(candidate)) return candidate;
  }
  return config.appOrigin;
}

/**
 * Build the OAuth callback on the same hostname the browser used, but on the API
 * port. Both the frontend (5173) and API (4000) are same-site, so the state and
 * session cookies are shared across ports.
 */
export function oauthCallbackUri(webOrigin: string): string {
  const web = new URL(webOrigin);
  const api = new URL(config.apiPublicUrl);
  if (web.host === api.host) return `${web.origin}/api/auth/google/callback`;
  const port = api.port ? `:${api.port}` : '';
  return `${web.protocol}//${web.hostname}${port}/api/auth/google/callback`;
}

/**
 * Localhost uses a local HTTP callback. LAN and remote clients must use the
 * configured public HTTPS callback (Cloudflare Tunnel or custom domain), which
 * Google has registered. Never hand Google a private LAN IP callback.
 */
export function oauthCallbackFor(webOrigin: string): string | null {
  if (isLoopbackOrigin(webOrigin)) return oauthCallbackUri(webOrigin);
  if (isPublicOAuthConfigured()) return config.google.redirectUri;
  return null;
}

/** The browser origin to land on after sign-in, always allow-listed. */
export function oauthSuccessOrigin(webOrigin: string): string {
  if (config.oauthSuccessRedirect && isAllowedOrigin(config.oauthSuccessRedirect)) {
    return normalizeOrigin(config.oauthSuccessRedirect) ?? webOrigin;
  }
  return webOrigin;
}

// Fail fast rather than redirecting a logged-in user to an untrusted origin.
if (config.oauthSuccessRedirect && !isAllowedOrigin(config.oauthSuccessRedirect)) {
  throw new Error(
    'OAUTH_SUCCESS_REDIRECT must be listed in CORS_ALLOWED_ORIGINS (or match APP_ORIGIN/API_PUBLIC_URL).',
  );
}
