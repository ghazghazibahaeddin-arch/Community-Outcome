import { NextRequest, NextResponse } from 'next/server';
import { isHttpsRequest, setSessionCookie } from '@/lib/services/auth';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import {
  getTelegramRedirectUri,
  getVerifiedAppUrl,
  TELEGRAM_OIDC_STATE_COOKIE_NAME,
  verifyCookiePayload
} from '@/lib/services/securityConfig';
import { completeVerifiedTelegramAuth } from '@/lib/services/telegramAuthSession';
import { exchangeTelegramOidcCode, verifyTelegramOidcIdToken } from '@/lib/services/telegramOidc';
import { resolveRuntimeEnvAsync } from '@/lib/env';

interface StoredTelegramOidcState {
  state?: string;
  nonce?: string;
  codeVerifier?: string;
  intent?: 'owner' | 'member';
  returnTo?: string;
  entryTicket?: string;
  inviteCode?: string;
  createdAt?: number;
}

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);

  const clearStateCookie = (res: NextResponse) => {
    res.cookies.set({
      name: TELEGRAM_OIDC_STATE_COOKIE_NAME,
      value: '',
      httpOnly: true,
      secure: isHttpsRequest(req),
      sameSite: 'lax',
      path: '/',
      maxAge: 0
    });
    return res;
  };

  const clientIp = getClientIp(req);
  const rl = await checkRateLimitAsync({ key: `auth_tg_cb:${clientIp}`, limit: 30, windowMs: 60_000 }, env);
  if (!rl.allowed) {
    return clearStateCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&auth_error=${encodeURIComponent(
          'Too many Telegram authentication attempts. Please try again shortly.'
        )}`
      )
    );
  }

  const errorParam = url.searchParams.get('error');
  const errorDesc = url.searchParams.get('error_description');
  if (errorParam) {
    return clearStateCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&auth_error=${encodeURIComponent(
          errorDesc || errorParam || 'Telegram OIDC authorization was cancelled or denied.'
        )}`
      )
    );
  }

  const code = (url.searchParams.get('code') || '').trim();
  const state = (url.searchParams.get('state') || '').trim();
  if (!code || !state) {
    return clearStateCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&auth_error=${encodeURIComponent(
          'Missing authorization code or state from Telegram OIDC callback.'
        )}`
      )
    );
  }

  const rawStateCookie = req.cookies.get(TELEGRAM_OIDC_STATE_COOKIE_NAME)?.value;
  const stored = verifyCookiePayload<StoredTelegramOidcState>(rawStateCookie, env);
  if (
    !stored ||
    !stored.state ||
    !stored.nonce ||
    !stored.codeVerifier ||
    stored.state !== state ||
    (stored.createdAt && Date.now() - stored.createdAt > 10 * 60 * 1000)
  ) {
    return clearStateCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&auth_error=${encodeURIComponent(
          'Invalid or expired Telegram OIDC security state. Please retry sign-in.'
        )}`
      )
    );
  }

  const exchange = await exchangeTelegramOidcCode({
    code,
    codeVerifier: stored.codeVerifier,
    redirectUri: getTelegramRedirectUri(env),
    explicitEnv: env
  });
  if (!exchange.ok) {
    return clearStateCookie(
      NextResponse.redirect(`${appUrl}/?tab=member&auth_error=${encodeURIComponent(exchange.error)}`)
    );
  }

  const verified = await verifyTelegramOidcIdToken({
    idToken: exchange.idToken,
    expectedNonce: stored.nonce,
    explicitEnv: env,
    requireNonce: true
  });
  if (!verified.ok) {
    return clearStateCookie(
      NextResponse.redirect(`${appUrl}/?tab=member&auth_error=${encodeURIComponent(verified.error)}`)
    );
  }

  const outcome = await completeVerifiedTelegramAuth(req, env, verified.identity, {
    intent: stored.intent,
    returnTo: stored.returnTo,
    entryTicket: stored.entryTicket,
    inviteCode: stored.inviteCode
  });
  if (!outcome.ok) {
    return clearStateCookie(
      NextResponse.redirect(`${appUrl}/?tab=member&auth_error=${encodeURIComponent(outcome.error)}`)
    );
  }

  const res = clearStateCookie(NextResponse.redirect(`${appUrl}${outcome.nextUrl}`));
  setSessionCookie(res, outcome.rawToken, { req, expiresAt: outcome.expiresAt });
  return res;
}

export async function POST(_req: NextRequest, _context?: any) {
  return NextResponse.json(
    {
      success: false,
      error: 'Method not allowed on OIDC callback. Submit id_token from telegram-login.js to POST /api/auth/telegram/login.'
    },
    { status: 405 }
  );
}
