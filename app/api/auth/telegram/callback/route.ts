import { NextRequest, NextResponse } from 'next/server';
import {
  exchangeTelegramAuthorizationCode,
  TELEGRAM_OIDC_COOKIE_NAME,
  TelegramOidcSessionState,
  verifyTelegramIdToken
} from '@/lib/services/telegramOidc';
import { completeVerifiedTelegramAuth } from '@/lib/services/telegramAuthSession';
import { isHttpsRequest, setSessionCookie } from '@/lib/services/auth';
import { getVerifiedAppUrl, verifyCookiePayload } from '@/lib/services/securityConfig';
import { getRuntimeEnv } from '@/lib/env';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';

const OIDC_STATE_MAX_AGE_MS = 10 * 60 * 1000;

export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);

  const clientIp = getClientIp(req);
  const rl = await checkRateLimitAsync({ key: `auth_tg_cb:${clientIp}`, limit: 30, windowMs: 60_000 }, env);
  if (!rl.allowed) {
    return NextResponse.redirect(
      `${appUrl}/?tab=member&auth_error=${encodeURIComponent('Too many Telegram authentication attempts. Please try again shortly.')}`
    );
  }

  // If legacy Telegram Login Widget params arrive at /callback, forward to HMAC-SHA256 /login handler
  if (url.searchParams.get('id') && url.searchParams.get('hash')) {
    return NextResponse.redirect(`${appUrl}/api/auth/telegram/login${url.search}`);
  }

  const clearOidcCookie = (res: NextResponse) => {
    res.cookies.set({
      name: TELEGRAM_OIDC_COOKIE_NAME,
      value: '',
      httpOnly: true,
      secure: isHttpsRequest(req),
      sameSite: 'lax',
      path: '/',
      maxAge: 0
    });
    return res;
  };

  const oauthError = url.searchParams.get('error');
  if (oauthError) {
    const oauthErrorDesc = url.searchParams.get('error_description') || oauthError;
    return clearOidcCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&auth_error=${encodeURIComponent(`Telegram login canceled or declined: ${oauthErrorDesc}`)}`
      )
    );
  }

  const code = (url.searchParams.get('code') || '').trim();
  const state = (url.searchParams.get('state') || '').trim();
  if (!code || !state) {
    return clearOidcCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&auth_error=${encodeURIComponent('Missing Telegram authorization code or state.')}`
      )
    );
  }

  const cookieRaw = req.cookies.get(TELEGRAM_OIDC_COOKIE_NAME)?.value;
  const storedState = verifyCookiePayload<TelegramOidcSessionState>(cookieRaw, env);
  if (!storedState || !storedState.state || storedState.state !== state) {
    return clearOidcCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&auth_error=${encodeURIComponent('Telegram OAuth CSRF state mismatch or missing session cookie.')}`
      )
    );
  }

  if (!storedState.createdAt || Date.now() - storedState.createdAt > OIDC_STATE_MAX_AGE_MS) {
    return clearOidcCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&auth_error=${encodeURIComponent('Telegram sign-in session expired. Please try logging in again.')}`
      )
    );
  }

  // Exchange authorization code + PKCE verifier at oauth.telegram.org/token
  const exchangeRes = await exchangeTelegramAuthorizationCode(
    {
      code,
      codeVerifier: storedState.codeVerifier,
      redirectUri: storedState.redirectUri
    },
    env
  );

  if (!exchangeRes.success || !exchangeRes.idToken) {
    return clearOidcCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&auth_error=${encodeURIComponent(
          exchangeRes.error || 'Failed to exchange Telegram authorization code.'
        )}`
      )
    );
  }

  // Verify JWT ID token signature via JWKS + iss + aud + exp + nonce
  const verifyRes = await verifyTelegramIdToken(
    exchangeRes.idToken,
    storedState.nonce,
    storedState.clientId,
    env
  );

  if (!verifyRes.valid || !verifyRes.payload) {
    return clearOidcCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&auth_error=${encodeURIComponent(
          verifyRes.error || 'Telegram ID token cryptographic verification failed.'
        )}`
      )
    );
  }

  const payload = verifyRes.payload;
  const telegramId = String(payload.sub || '').trim();
  if (!/^\d+$/.test(telegramId)) {
    return clearOidcCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&auth_error=${encodeURIComponent('Invalid Telegram subject identifier in ID token.')}`
      )
    );
  }

  const username = (payload.preferred_username || payload.username || '').replace(/^@/, '').trim() || undefined;
  const displayName =
    (payload.name || '').trim() ||
    [payload.given_name, payload.family_name].filter(Boolean).join(' ').trim() ||
    username ||
    `tg_${telegramId}`;

  const outcome = await completeVerifiedTelegramAuth(
    req,
    env,
    {
      telegramId,
      username,
      displayName,
      photoUrl: payload.picture
    },
    {
      intent: storedState.intent,
      returnTo: storedState.returnTo,
      entryTicket: storedState.entryTicket,
      inviteCode: storedState.inviteCode
    }
  );

  if (!outcome.ok) {
    return clearOidcCookie(
      NextResponse.redirect(`${appUrl}/?tab=member&auth_error=${encodeURIComponent(outcome.error)}`)
    );
  }

  const res = clearOidcCookie(NextResponse.redirect(`${appUrl}${outcome.nextUrl}`));
  setSessionCookie(res, outcome.rawToken, { req, expiresAt: outcome.expiresAt });
  return res;
}

export async function POST(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  return NextResponse.json(
    {
      success: false,
      error: 'Telegram OIDC callback uses GET redirect from oauth.telegram.org. For Login Widget payloads use POST /api/auth/telegram/login.',
      authorizeEndpoint: `${appUrl}/api/auth/telegram/authorize`,
      loginEndpoint: `${appUrl}/api/auth/telegram/login`
    },
    { status: 405 }
  );
}
