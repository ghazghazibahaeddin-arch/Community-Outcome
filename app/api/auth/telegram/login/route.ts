import { NextRequest, NextResponse } from 'next/server';
import { isHttpsRequest, setSessionCookie } from '@/lib/services/auth';
import { completeVerifiedTelegramAuth } from '@/lib/services/telegramAuthSession';
import { verifyTelegramOidcIdToken } from '@/lib/services/telegramOidc';
import {
  getVerifiedAppUrl,
  TELEGRAM_LOGIN_NONCE_COOKIE_NAME,
  verifyCookiePayload
} from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody } from '@/lib/services/validation';

interface StoredLoginNoncePayload {
  nonce?: string;
  iat?: number;
}

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);

  if (url.searchParams.get('id') && url.searchParams.get('hash')) {
    return NextResponse.redirect(
      `${appUrl}/?tab=member&auth_error=${encodeURIComponent(
        'Legacy Telegram Login Widget (bot_id/hash) was deprecated by Telegram. Please sign in with Telegram OpenID Connect.'
      )}`
    );
  }

  return NextResponse.redirect(`${appUrl}/?tab=member&auth_method=telegram_oidc`);
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const clientIp = getClientIp(req);
  const rl = await checkRateLimitAsync({ key: `auth_tg_login:${clientIp}`, limit: 30, windowMs: 60_000 }, env);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many Telegram authentication attempts. Please try again shortly.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
  }

  const parsed = await safeParseJsonBody<{
    id_token?: string;
    idToken?: string;
    intent?: 'owner' | 'member';
    returnTo?: string;
    entryTicket?: string;
    inviteCode?: string;
    id?: number | string;
    hash?: string;
    [key: string]: unknown;
  }>(req);

  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }

  const body = parsed.data;
  const rawIdToken =
    typeof body.id_token === 'string' && body.id_token.trim()
      ? body.id_token.trim()
      : typeof body.idToken === 'string' && body.idToken.trim()
        ? body.idToken.trim()
        : '';

  if (!rawIdToken && body.id !== undefined && body.hash) {
    return NextResponse.json(
      {
        success: false,
        error:
          'Legacy Telegram Login Widget HMAC payload is retired because Telegram deprecated oauth.telegram.org/auth?bot_id=...; authenticate with Telegram OpenID Connect (id_token via telegram-login.js or /api/auth/telegram/authorize).'
      },
      { status: 410 }
    );
  }

  if (!rawIdToken) {
    return NextResponse.json(
      {
        success: false,
        error: 'Missing required Telegram OIDC id_token JWT.'
      },
      { status: 400 }
    );
  }

  const clearNonceCookie = (res: NextResponse) => {
    res.cookies.set({
      name: TELEGRAM_LOGIN_NONCE_COOKIE_NAME,
      value: '',
      httpOnly: true,
      secure: isHttpsRequest(req),
      sameSite: 'lax',
      path: '/',
      maxAge: 0
    });
    return res;
  };

  const rawNonceCookie = req.cookies.get(TELEGRAM_LOGIN_NONCE_COOKIE_NAME)?.value;
  const noncePayload = verifyCookiePayload<StoredLoginNoncePayload>(rawNonceCookie, env);
  if (
    !noncePayload ||
    !noncePayload.nonce ||
    (noncePayload.iat && Date.now() - noncePayload.iat > 10 * 60 * 1000)
  ) {
    return clearNonceCookie(
      NextResponse.json(
        {
          success: false,
          error: 'Missing or expired Telegram OIDC login nonce cookie. Refresh sign-in and try again.'
        },
        { status: 401 }
      )
    );
  }

  const verified = await verifyTelegramOidcIdToken({
    idToken: rawIdToken,
    expectedNonce: noncePayload.nonce,
    explicitEnv: env,
    requireNonce: true
  });

  if (!verified.ok) {
    return clearNonceCookie(
      NextResponse.json({ success: false, error: verified.error }, { status: verified.status })
    );
  }

  const outcome = await completeVerifiedTelegramAuth(req, env, verified.identity, {
    intent: body.intent,
    returnTo: body.returnTo,
    entryTicket: body.entryTicket,
    inviteCode: body.inviteCode
  });

  if (!outcome.ok) {
    return clearNonceCookie(
      NextResponse.json({ success: false, error: outcome.error }, { status: outcome.status })
    );
  }

  const res = clearNonceCookie(
    NextResponse.json({
      success: true,
      authMethod: 'telegram_oidc_id_token',
      user: outcome.user,
      sessionToken: outcome.rawToken,
      linkedExisting: outcome.linkedExisting,
      discovery: outcome.discovery,
      nextUrl: outcome.nextUrl
    })
  );

  setSessionCookie(res, outcome.rawToken, { req, expiresAt: outcome.expiresAt });
  return res;
}
