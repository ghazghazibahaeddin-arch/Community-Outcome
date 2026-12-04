import { NextRequest, NextResponse } from 'next/server';
import {
  isHttpsRequest,
  setSessionCookie,
  TelegramAuthData,
  verifyTelegramAuthData
} from '@/lib/services/auth';
import { completeVerifiedTelegramAuth } from '@/lib/services/telegramAuthSession';
import { getTelegramOidcClientId, verifyTelegramIdToken } from '@/lib/services/telegramOidc';
import {
  getVerifiedAppUrl,
  TELEGRAM_LOGIN_NONCE_COOKIE_NAME,
  verifyCookiePayload
} from '@/lib/services/securityConfig';
import { getRuntimeEnv, CloudflareEnv } from '@/lib/env';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody } from '@/lib/services/validation';

const LOGIN_NONCE_MAX_AGE_MS = 60 * 60 * 1000;

function extractTelegramPayloadFromParams(params: URLSearchParams): TelegramAuthData | null {
  const idRaw = params.get('id');
  const authDateRaw = params.get('auth_date');
  const hash = params.get('hash');
  if (!idRaw || !authDateRaw || !hash) return null;

  return {
    id: Number(idRaw),
    first_name: params.get('first_name') || '',
    last_name: params.get('last_name') || undefined,
    username: params.get('username') || undefined,
    photo_url: params.get('photo_url') || undefined,
    auth_date: Number(authDateRaw),
    hash
  };
}

function clearLoginNonceCookie(req: NextRequest, res: NextResponse): NextResponse {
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
}

async function handleTelegramIdTokenAuth(
  req: NextRequest,
  env: CloudflareEnv,
  idToken: string,
  options: {
    intent?: 'owner' | 'member';
    returnTo?: string;
    entryTicket?: string;
    inviteCode?: string;
  }
) {
  const cookieRaw = req.cookies.get(TELEGRAM_LOGIN_NONCE_COOKIE_NAME)?.value;
  const storedNonce = verifyCookiePayload<{ nonce?: string; createdAt?: number }>(cookieRaw, env);
  if (
    !storedNonce ||
    !storedNonce.nonce ||
    !storedNonce.createdAt ||
    Date.now() - storedNonce.createdAt > LOGIN_NONCE_MAX_AGE_MS
  ) {
    return {
      ok: false as const,
      status: 401,
      error: 'Telegram login session nonce expired or missing. Please click Log in with Telegram again.'
    };
  }

  const clientId = getTelegramOidcClientId(env);
  const verifyRes = await verifyTelegramIdToken(idToken, storedNonce.nonce, clientId, env);
  if (!verifyRes.valid || !verifyRes.payload) {
    return {
      ok: false as const,
      status: 401,
      error: verifyRes.error || 'Telegram ID token cryptographic verification failed.'
    };
  }

  const payload = verifyRes.payload;
  // telegram-login.js puts the canonical numeric Telegram Bot API user ID in payload.id
  // (falling back to payload.sub when id is omitted).
  const telegramId =
    payload.id !== undefined && payload.id !== null && String(payload.id).trim() !== ''
      ? String(payload.id).trim()
      : String(payload.sub || '').trim();

  if (!/^\d+$/.test(telegramId)) {
    return {
      ok: false as const,
      status: 400,
      error: 'Invalid numeric Telegram user identifier in ID token.'
    };
  }

  const username = (payload.preferred_username || payload.username || '').replace(/^@/, '').trim() || undefined;
  const displayName =
    (payload.name || '').trim() ||
    [payload.given_name, payload.family_name].filter(Boolean).join(' ').trim() ||
    username ||
    `tg_${telegramId}`;

  return completeVerifiedTelegramAuth(
    req,
    env,
    {
      telegramId,
      username,
      displayName,
      photoUrl: payload.picture
    },
    options
  );
}

async function handleTelegramWidgetAuth(
  req: NextRequest,
  env: CloudflareEnv,
  rawAuthData: Partial<TelegramAuthData> | null,
  options: {
    intent?: 'owner' | 'member';
    returnTo?: string;
    entryTicket?: string;
    inviteCode?: string;
  }
) {
  const botToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) {
    return {
      ok: false as const,
      status: 503,
      error: 'Telegram Bot token is not configured in the server runtime environment.'
    };
  }

  if (!rawAuthData || rawAuthData.id === undefined || rawAuthData.auth_date === undefined || !rawAuthData.hash) {
    return {
      ok: false as const,
      status: 400,
      error: 'Missing required Telegram Login fields (id_token or id, auth_date, hash).'
    };
  }

  const parsedId = Number(rawAuthData.id);
  const parsedAuthDate = Number(rawAuthData.auth_date);
  if (!Number.isSafeInteger(parsedId) || parsedId <= 0 || !Number.isSafeInteger(parsedAuthDate) || parsedAuthDate <= 0) {
    return {
      ok: false as const,
      status: 400,
      error: 'Invalid numeric Telegram user id or auth_date.'
    };
  }

  const normalizedPayload: TelegramAuthData = {
    id: parsedId,
    first_name: typeof rawAuthData.first_name === 'string' ? rawAuthData.first_name : '',
    last_name: typeof rawAuthData.last_name === 'string' && rawAuthData.last_name ? rawAuthData.last_name : undefined,
    username: typeof rawAuthData.username === 'string' && rawAuthData.username ? rawAuthData.username : undefined,
    photo_url: typeof rawAuthData.photo_url === 'string' && rawAuthData.photo_url ? rawAuthData.photo_url : undefined,
    auth_date: parsedAuthDate,
    hash: String(rawAuthData.hash)
  };

  const verification = verifyTelegramAuthData(normalizedPayload, botToken, env);
  if (!verification.valid) {
    return {
      ok: false as const,
      status: 401,
      error: verification.error || 'Invalid Telegram Login Widget signature.'
    };
  }

  const telegramId = String(parsedId);
  const displayName =
    [normalizedPayload.first_name, normalizedPayload.last_name].filter(Boolean).join(' ').trim() ||
    normalizedPayload.username ||
    `tg_${telegramId}`;

  return completeVerifiedTelegramAuth(
    req,
    env,
    {
      telegramId,
      username: normalizedPayload.username,
      displayName,
      photoUrl: normalizedPayload.photo_url
    },
    options
  );
}

export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);

  const clientIp = getClientIp(req);
  const rl = await checkRateLimitAsync({ key: `auth_tg_login:${clientIp}`, limit: 30, windowMs: 60_000 }, env);
  if (!rl.allowed) {
    return NextResponse.redirect(
      `${appUrl}/?auth_error=${encodeURIComponent('Too many Telegram authentication attempts. Please try again shortly.')}`
    );
  }

  const widgetPayload = extractTelegramPayloadFromParams(url.searchParams);
  if (!widgetPayload) {
    return NextResponse.redirect(`${appUrl}/?tab=member&auth_method=telegram_login`);
  }

  const intentParam = url.searchParams.get('intent');
  const outcome = await handleTelegramWidgetAuth(req, env, widgetPayload, {
    intent: intentParam === 'owner' ? 'owner' : 'member',
    returnTo: url.searchParams.get('returnTo') || undefined,
    entryTicket: url.searchParams.get('entryTicket') || url.searchParams.get('ticket') || undefined,
    inviteCode: url.searchParams.get('invite') || undefined
  });

  if (!outcome.ok) {
    return NextResponse.redirect(`${appUrl}/?auth_error=${encodeURIComponent(outcome.error)}`);
  }

  const res = NextResponse.redirect(`${appUrl}${outcome.nextUrl}`);
  setSessionCookie(res, outcome.rawToken, { req, expiresAt: outcome.expiresAt });
  return res;
}

export async function POST(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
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
    authData?: Partial<TelegramAuthData>;
    id?: number | string;
    first_name?: string;
    last_name?: string;
    username?: string;
    photo_url?: string;
    auth_date?: number | string;
    hash?: string;
    intent?: 'owner' | 'member';
    returnTo?: string;
    entryTicket?: string;
    inviteCode?: string;
  }>(req);

  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }

  const body = parsed.data;
  const authOptions = {
    intent: body.intent,
    returnTo: body.returnTo,
    entryTicket: body.entryTicket,
    inviteCode: body.inviteCode
  };

  const rawIdToken = (body.id_token || body.idToken || '').trim();
  if (rawIdToken) {
    const outcome = await handleTelegramIdTokenAuth(req, env, rawIdToken, authOptions);
    if (!outcome.ok) {
      return clearLoginNonceCookie(
        req,
        NextResponse.json({ success: false, error: outcome.error }, { status: outcome.status })
      );
    }

    const res = clearLoginNonceCookie(
      req,
      NextResponse.json({
        success: true,
        authMethod: 'telegram_login_js',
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

  const widgetPayload: Partial<TelegramAuthData> = body.authData || {
    id: body.id !== undefined ? Number(body.id) : undefined,
    first_name: body.first_name,
    last_name: body.last_name,
    username: body.username,
    photo_url: body.photo_url,
    auth_date: body.auth_date !== undefined ? Number(body.auth_date) : undefined,
    hash: body.hash
  };

  const outcome = await handleTelegramWidgetAuth(req, env, widgetPayload, authOptions);
  if (!outcome.ok) {
    return NextResponse.json({ success: false, error: outcome.error }, { status: outcome.status });
  }

  const res = NextResponse.json({
    success: true,
    authMethod: 'telegram_widget_hmac',
    user: outcome.user,
    sessionToken: outcome.rawToken,
    linkedExisting: outcome.linkedExisting,
    discovery: outcome.discovery,
    nextUrl: outcome.nextUrl
  });

  setSessionCookie(res, outcome.rawToken, { req, expiresAt: outcome.expiresAt });
  return res;
}
