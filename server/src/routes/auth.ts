import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import type { RowDataPacket } from 'mysql2';
import { config } from '../config/env';
import { execute, queryOne } from '../db/pool';
import { decryptSecret, encryptSecret, hashToken, pkceChallenge, randomToken, safeEqual } from '../lib/crypto';
import { ApiError } from '../lib/errors';
import {
  isAllowedOrigin,
  isLoopbackOrigin,
  isPublicOAuthConfigured,
  normalizeOrigin,
  oauthCallbackFor,
  oauthSuccessOrigin,
  requestWebOrigin,
} from '../lib/origins';
import { logger } from '../lib/logger';
import { asyncHandler } from '../middleware/async-handler';
import { requireAccount, requireAuth } from '../middleware/auth';
import { rateLimit } from '../middleware/rate-limit';
import { disconnectAccount, findAccountForUser, upsertGoogleAccount } from '../services/accounts';
import {
  buildGoogleAuthUrl,
  exchangeGoogleCode,
  fetchGoogleUserInfo,
  isGoogleConfigured,
  revokeGoogleToken,
} from '../services/google-oauth';
import {
  SESSION_COOKIE,
  createSession,
  destroySession,
  destroyUserSessions,
  sessionCookieOptions,
} from '../services/sessions';
import { deleteCredentials, storeTokens } from '../services/tokens';

export const authRouter = Router();

const STATE_COOKIE = 'mmails_oauth_state';
const STATE_TTL_MS = 10 * 60 * 1000;

interface OAuthStateRow extends RowDataPacket {
  state_hash: string;
  code_verifier_enc: string;
  redirect_to: string | null;
  redirect_uri: string | null;
  expires_at: Date;
}

interface OAuthHandoffRow extends RowDataPacket {
  id: string;
  user_id: string;
  destination: string;
  expires_at: Date;
  used_at: Date | null;
}

function redirectToClient(origin: string, params: Record<string, string>): string {
  const url = new URL(origin);
  url.pathname = '/login';
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

function clearStateCookie(res: Response): void {
  res.clearCookie(STATE_COOKIE, { path: '/' });
}

authRouter.get(
  '/google/start',
  rateLimit({ windowMs: 60_000, max: 20, prefix: 'oauth-start' }),
  asyncHandler(async (req, res) => {
    if (!isGoogleConfigured()) {
      throw new ApiError(
        503,
        'google_not_configured',
        'Gmail connection is not configured yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the server environment.',
      );
    }

    const state = randomToken(24);
    const verifier = randomToken(48);
    const expiresAt = new Date(Date.now() + STATE_TTL_MS);

    const requestedReturn =
      typeof req.query.return_origin === 'string' ? req.query.return_origin.trim() : '';
    if (requestedReturn && !isAllowedOrigin(requestedReturn)) {
      throw ApiError.badRequest('That return address is not allowed.');
    }

    const requestOrigin = requestWebOrigin(req);
    const webOrigin = requestedReturn
      ? normalizeOrigin(requestedReturn) ?? requestOrigin
      : requestOrigin;
    const publicBase = isPublicOAuthConfigured()
      ? new URL(config.google.redirectUri).origin
      : null;

    // LAN starts arrive through the Vite proxy on the private origin. Move the
    // top-level navigation to the public callback origin first so the state
    // cookie lives on the host that receives Google's redirect.
    if (!isLoopbackOrigin(webOrigin)) {
      if (!publicBase) {
        throw new ApiError(
          503,
          'lan_oauth_not_configured',
          'LAN Google sign-in needs a public HTTPS callback. Configure GOOGLE_REDIRECT_URI with a Cloudflare Tunnel or HTTPS domain and register it in Google Cloud Console.',
        );
      }
      if (new URL(requestOrigin).origin !== publicBase) {
        const target = new URL('/api/auth/google/start', publicBase);
        target.searchParams.set('return_origin', webOrigin);
        return res.redirect(302, target.toString());
      }
    }

    const redirectUri = oauthCallbackFor(webOrigin);
    if (!redirectUri) {
      throw new ApiError(
        503,
        'lan_oauth_not_configured',
        'LAN Google sign-in needs a public HTTPS callback. Configure GOOGLE_REDIRECT_URI with a Cloudflare Tunnel or HTTPS domain and register it in Google Cloud Console.',
      );
    }

    await execute(
      'INSERT INTO oauth_states (state_hash, code_verifier_enc, redirect_to, redirect_uri, expires_at) VALUES (?, ?, ?, ?, ?)',
      [hashToken(state), encryptSecret(verifier), webOrigin, redirectUri, expiresAt],
    );

    res.cookie(STATE_COOKIE, state, {
      httpOnly: true,
      secure: config.session.cookieSecure || config.isProduction || req.protocol === 'https',
      sameSite: 'lax',
      path: '/',
      maxAge: STATE_TTL_MS,
    });

    const authUrl = buildGoogleAuthUrl({
      state,
      codeChallenge: pkceChallenge(verifier),
      loginHint: req.auth?.user.email,
      redirectUri,
    });
    res.redirect(authUrl);
  }),
);

authRouter.get(
  '/google/callback',
  rateLimit({ windowMs: 60_000, max: 30, prefix: 'oauth-callback' }),
  asyncHandler(async (req, res) => {
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const oauthError = typeof req.query.error === 'string' ? req.query.error : '';

    try {
      if (oauthError) {
        logger.info('oauth_denied', { reason: oauthError });
        const reason = oauthError === 'access_denied' ? 'access_denied' : 'oauth_failed';
        return res.redirect(redirectToClient(config.appOrigin, { error: reason }));
      }

      if (!state || !code) {
        return res.redirect(redirectToClient(config.appOrigin, { error: 'invalid_request' }));
      }

      const cookieState = req.cookies?.[STATE_COOKIE];
      if (typeof cookieState !== 'string' || !safeEqual(cookieState, state)) {
        return res.redirect(redirectToClient(config.appOrigin, { error: 'invalid_state' }));
      }

      const stateRow = await queryOne<OAuthStateRow>(
        'SELECT state_hash, code_verifier_enc, redirect_to, redirect_uri, expires_at FROM oauth_states WHERE state_hash = ?',
        [hashToken(state)],
      );
      // Single-use state: remove it before exchanging the code.
      await execute('DELETE FROM oauth_states WHERE state_hash = ?', [hashToken(state)]);
      clearStateCookie(res);

      if (!stateRow || new Date(stateRow.expires_at).getTime() <= Date.now()) {
        return res.redirect(redirectToClient(config.appOrigin, { error: 'state_expired' }));
      }

      const webOrigin =
        stateRow.redirect_to && isAllowedOrigin(stateRow.redirect_to)
          ? stateRow.redirect_to
          : config.appOrigin;
      const successOrigin = oauthSuccessOrigin(webOrigin);
      const redirectUri = stateRow.redirect_uri ?? oauthCallbackFor(webOrigin);
      if (!redirectUri) {
        return res.redirect(redirectToClient(successOrigin, { error: 'lan_oauth_not_configured' }));
      }

      let verifier: string;
      try {
        verifier = decryptSecret(stateRow.code_verifier_enc);
      } catch {
        return res.redirect(redirectToClient(webOrigin, { error: 'invalid_state' }));
      }

      const tokens = await exchangeGoogleCode(code, verifier, redirectUri);
      const profile = await fetchGoogleUserInfo(tokens.access_token);

      if (profile.email_verified === false) {
        return res.redirect(redirectToClient(webOrigin, { error: 'email_unverified' }));
      }

      const { user, account } = await upsertGoogleAccount(profile);
      await storeTokens(account.id, tokens, { keepRefreshTokenIfMissing: true });

      const syncState = await queryOne<RowDataPacket & { initial_sync_completed_at: Date | null }>(
        'SELECT initial_sync_completed_at FROM sync_states WHERE account_id = ?',
        [account.id],
      );
      const destination = syncState?.initial_sync_completed_at ? '/' : '/onboarding';

      // The callback may live on a public HTTPS tunnel while the browser is on an
      // HTTP LAN origin. Cookies cannot cross that boundary, so hand off a
      // single-use code and let the frontend exchange it on its own origin.
      const handoffCode = randomToken(32);
      await execute(
        `INSERT INTO oauth_handoffs (id, user_id, code_hash, origin, destination, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          crypto.randomUUID(),
          user.id,
          hashToken(handoffCode),
          successOrigin,
          destination,
          new Date(Date.now() + 2 * 60 * 1000),
        ],
      );

      logger.info('oauth_connected', { userId: user.id, accountId: account.id });
      return res.redirect(
        `${successOrigin}/auth/complete?code=${encodeURIComponent(handoffCode)}`,
      );
    } catch (error) {
      logger.warn('oauth_callback_failed', { error });
      const message = error instanceof ApiError && error.code === 'google_not_configured'
        ? 'google_not_configured'
        : 'oauth_failed';
      return res.redirect(redirectToClient(config.appOrigin, { error: message }));
    }
  }),
);

authRouter.post(
  '/handoff',
  rateLimit({ windowMs: 60_000, max: 30, prefix: 'oauth-handoff' }),
  asyncHandler(async (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (code.length < 20) {
      throw ApiError.badRequest('That sign-in link is incomplete. Please sign in again.');
    }

    const row = await queryOne<OAuthHandoffRow>(
      'SELECT id, user_id, destination, expires_at, used_at FROM oauth_handoffs WHERE code_hash = ? LIMIT 1',
      [hashToken(code)],
    );
    if (!row || row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
      throw ApiError.badRequest('That sign-in link expired. Please sign in again.');
    }

    const claimed = await execute(
      'UPDATE oauth_handoffs SET used_at = NOW(3) WHERE id = ? AND used_at IS NULL',
      [row.id],
    );
    if (claimed.affectedRows !== 1) {
      throw ApiError.badRequest('That sign-in link was already used. Please sign in again.');
    }

    const session = await createSession(row.user_id, {
      userAgent: req.get('user-agent') ?? null,
      ip: req.ip ?? null,
    });
    res.cookie(SESSION_COOKIE, session.token, sessionCookieOptions(session.expiresAt));
    res.json({
      ok: true,
      destination: row.destination.startsWith('/') ? row.destination : '/',
    });
  }),
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE];
    if (typeof token === 'string') await destroySession(token);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true });
  }),
);

authRouter.post(
  '/disconnect',
  requireAuth,
  asyncHandler(async (req, res) => {
    // Deliberately not gated by requireAccount: a revoked/expired grant must never trap a user.
    const account = req.account ?? (await findAccountForUser(req.auth!.user.id));
    if (!account) {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      res.json({ ok: true, disconnected: true });
      return;
    }

    const refreshToken = await deleteCredentials(account.id);
    if (refreshToken) await revokeGoogleToken(refreshToken);

    // Remove locally stored mail metadata; nothing is kept after disconnect.
    await execute('DELETE FROM mail_threads WHERE account_id = ?', [account.id]);
    await execute('DELETE FROM message_category_overrides WHERE account_id = ?', [account.id]);
    await execute('DELETE FROM saved_items WHERE account_id = ?', [account.id]);
    await execute('DELETE FROM otp_dismissals WHERE account_id = ?', [account.id]);
    await execute('DELETE FROM send_attempts WHERE account_id = ?', [account.id]);
    await execute(
      `UPDATE sync_states SET history_id = NULL, initial_sync_completed_at = NULL,
       oldest_message_at = NULL, oldest_page_token = NULL, older_sync_exhausted = 0,
       last_sync_error = NULL, sync_status = 'idle' WHERE account_id = ?`,
      [account.id],
    );
    await disconnectAccount(account.id);

    if (req.auth) await destroyUserSessions(req.auth.user.id);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.json({ ok: true, disconnected: true });
  }),
);

authRouter.post(
  '/delete-account',
  requireAuth,
  asyncHandler(async (req, res) => {
    const confirm = typeof req.body?.confirm === 'string' ? req.body.confirm : '';
    if (confirm !== 'DELETE') {
      throw ApiError.badRequest('Type DELETE to confirm removing your Mmails account.');
    }

    const userId = req.auth!.user.id;
    const account = await findAccountForUser(userId);
    if (account) {
      const refreshToken = await deleteCredentials(account.id);
      if (refreshToken) await revokeGoogleToken(refreshToken);
    }

    // Deleting the user cascades sessions, accounts, mail metadata, rules and settings.
    await execute('DELETE FROM users WHERE id = ?', [userId]);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    logger.info('account_deleted', { userId });
    res.json({ ok: true });
  }),
);

authRouter.post(
  '/reconnect',
  requireAuth,
  asyncHandler(async (req, res) => {
    const account = await findAccountForUser(req.auth!.user.id);
    if (account) {
      await execute(`UPDATE mail_accounts SET status = 'connected' WHERE id = ?`, [account.id]);
    }
    res.redirect(302, '/api/auth/google/start');
  }),
);

authRouter.get(
  '/status',
  asyncHandler(async (req, res) => {
    res.json({
      googleConfigured: isGoogleConfigured(),
      lanOAuthReady: isPublicOAuthConfigured(),
      scopes: [
        'openid',
        'email',
        'profile',
        'https://www.googleapis.com/auth/gmail.modify',
        'https://www.googleapis.com/auth/gmail.send',
      ],
    });
  }),
);
