import { NextRequest, NextResponse } from 'next/server';
import {
  buildTelegramOidcAuthorization,
  TELEGRAM_OIDC_COOKIE_NAME
} from '@/lib/services/telegramOidc';
import { resolvePendingEntryTicket } from '@/lib/services/telegramAuthSession';
import { isHttpsRequest } from '@/lib/services/auth';
import { getVerifiedAppUrl, signCookiePayload } from '@/lib/services/securityConfig';
import { getRuntimeEnv, CloudflareEnv } from '@/lib/env';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody, sanitizeReturnTo } from '@/lib/services/validation';

function buildSignedOidcRedirectOrJson(
  req: NextRequest,
  env: CloudflareEnv,
  opts: {
    intent?: 'owner' | 'member';
    returnTo?: string;
    entryTicket?: string;
    inviteCode?: string;
    redirect: boolean;
  }
) {
  const { authUrl, sessionState } = buildTelegramOidcAuthorization(env, {
    intent: opts.intent,
    returnTo: opts.returnTo,
    entryTicket: opts.entryTicket,
    inviteCode: opts.inviteCode
  });

  const signedState = signCookiePayload(sessionState, env);
  const res = opts.redirect
    ? NextResponse.redirect(authUrl)
    : NextResponse.json({
        success: true,
        protocol: 'Telegram OIDC (PKCE S256)',
        authUrl,
        clientId: sessionState.clientId,
        redirectUri: sessionState.redirectUri
      });

  res.cookies.set({
    name: TELEGRAM_OIDC_COOKIE_NAME,
    value: signedState,
    httpOnly: true,
    secure: isHttpsRequest(req),
    sameSite: 'lax',
    path: '/',
    maxAge: 600
  });

  return res;
}

export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);
  const shouldRedirect = url.searchParams.get('redirect') !== 'false';

  const clientIp = getClientIp(req);
  const rl = await checkRateLimitAsync({ key: `auth_tg_oidc:${clientIp}`, limit: 30, windowMs: 60_000 }, env);
  if (!rl.allowed) {
    if (!shouldRedirect) {
      return NextResponse.json(
        { success: false, error: 'Too many Telegram login attempts. Please try again shortly.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }
    return NextResponse.redirect(
      `${appUrl}/?tab=member&auth_error=${encodeURIComponent('Too many Telegram login attempts. Please try again shortly.')}`
    );
  }

  const intent = url.searchParams.get('intent') === 'owner' ? 'owner' : 'member';
  const returnTo = sanitizeReturnTo(url.searchParams.get('returnTo'), '') || undefined;
  const rawEntryTicket = url.searchParams.get('entryTicket') || url.searchParams.get('ticket') || undefined;
  const entryTicket = resolvePendingEntryTicket(req, rawEntryTicket, env) || undefined;
  const inviteCode = url.searchParams.get('invite')?.trim() || undefined;

  return buildSignedOidcRedirectOrJson(req, env, {
    intent,
    returnTo,
    entryTicket,
    inviteCode,
    redirect: shouldRedirect
  });
}

export async function POST(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const clientIp = getClientIp(req);
  const rl = await checkRateLimitAsync({ key: `auth_tg_oidc:${clientIp}`, limit: 30, windowMs: 60_000 }, env);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many Telegram login attempts. Please try again shortly.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
  }

  const parsed = await safeParseJsonBody<{
    intent?: 'owner' | 'member';
    returnTo?: string;
    entryTicket?: string;
    inviteCode?: string;
  }>(req);

  const body = parsed.ok ? parsed.data : {};
  const intent = body.intent === 'owner' ? 'owner' : 'member';
  const returnTo = sanitizeReturnTo(body.returnTo, '') || undefined;
  const entryTicket = resolvePendingEntryTicket(req, body.entryTicket, env) || undefined;
  const inviteCode = body.inviteCode?.trim() || undefined;

  return buildSignedOidcRedirectOrJson(req, env, {
    intent,
    returnTo,
    entryTicket,
    inviteCode,
    redirect: false
  });
}
