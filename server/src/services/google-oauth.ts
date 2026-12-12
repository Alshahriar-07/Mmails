import { config } from '../config/env';
import { ApiError } from '../lib/errors';
import { logger } from '../lib/logger';

/**
 * Minimum scopes for the implemented features:
 * - gmail.modify: read mail, manage labels (read/unread, archive, trash), drafts
 * - gmail.send: send mail and drafts
 * - openid/email/profile: sign-in identity
 *
 * gmail.modify and gmail.send are restricted scopes. Google verification plus a
 * CASA security assessment are required before public launch.
 */
export const GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.send',
] as const;

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';

export interface GoogleTokenSet {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  id_token?: string;
}

export interface GoogleUserInfo {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
  email_verified?: boolean;
}

export class GoogleTokenError extends Error {
  constructor(
    public readonly reason: string,
    message: string,
  ) {
    super(message);
    this.name = 'GoogleTokenError';
  }
}

export function isGoogleConfigured(): boolean {
  return config.google.configured;
}

function requireConfigured(): void {
  if (!config.google.configured) {
    throw new ApiError(
      503,
      'google_not_configured',
      'Gmail connection is not configured on this server yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
    );
  }
}

export function buildGoogleAuthUrl(params: {
  state: string;
  codeChallenge: string;
  loginHint?: string;
  redirectUri?: string;
}): string {
  requireConfigured();
  const url = new URL(AUTH_ENDPOINT);
  url.searchParams.set('client_id', config.google.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri ?? config.google.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GOOGLE_SCOPES.join(' '));
  url.searchParams.set('access_type', 'offline');
  // Force a refresh token even on repeat connections; no incremental broad scopes.
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (params.loginHint) url.searchParams.set('login_hint', params.loginHint);
  return url.toString();
}

async function parseTokenResponse(response: Response): Promise<GoogleTokenSet> {
  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const reason = typeof payload.error === 'string' ? payload.error : `http_${response.status}`;
    const description =
      typeof payload.error_description === 'string' ? payload.error_description : 'Google rejected the token request.';
    logger.warn('google_token_error', { status: response.status, reason });
    throw new GoogleTokenError(reason, description);
  }
  if (typeof payload.access_token !== 'string') {
    throw new GoogleTokenError('invalid_response', 'Google did not return an access token.');
  }
  return payload as unknown as GoogleTokenSet;
}

async function postToken(body: URLSearchParams): Promise<GoogleTokenSet> {
  let response: Response;
  try {
    response = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
  } catch (error) {
    throw new GoogleTokenError('network_error', 'Could not reach Google. Check your connection and try again.');
  }
  return parseTokenResponse(response);
}

export async function exchangeGoogleCode(
  code: string,
  codeVerifier: string,
  redirectUri?: string,
): Promise<GoogleTokenSet> {
  requireConfigured();
  const body = new URLSearchParams({
    code,
    client_id: config.google.clientId,
    client_secret: config.google.clientSecret,
    redirect_uri: redirectUri ?? config.google.redirectUri,
    grant_type: 'authorization_code',
    code_verifier: codeVerifier,
  });
  return postToken(body);
}

export async function refreshGoogleToken(refreshToken: string): Promise<GoogleTokenSet> {
  requireConfigured();
  const body = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: config.google.clientId,
    client_secret: config.google.clientSecret,
    grant_type: 'refresh_token',
  });
  return postToken(body);
}

export async function revokeGoogleToken(token: string): Promise<void> {
  if (!token) return;
  try {
    const response = await fetch(`${REVOKE_ENDPOINT}?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    if (!response.ok && response.status !== 400) {
      logger.warn('google_revoke_failed', { status: response.status });
    }
  } catch {
    // Revocation is best-effort; local credentials are removed regardless.
    logger.warn('google_revoke_network_error');
  }
}

export async function fetchGoogleUserInfo(accessToken: string): Promise<GoogleUserInfo> {
  let response: Response;
  try {
    response = await fetch(USERINFO_ENDPOINT, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new ApiError(502, 'oauth_failed', 'Could not reach Google to finish sign-in.');
  }
  if (!response.ok) {
    throw new ApiError(401, 'oauth_failed', 'Google sign-in could not be verified. Please try again.');
  }
  const payload = (await response.json().catch(() => null)) as GoogleUserInfo | null;
  if (!payload?.sub || !payload.email) {
    throw new ApiError(401, 'oauth_failed', 'Google did not return an email address.');
  }
  return payload;
}
