import { NextRequest, NextResponse } from 'next/server';
import {
  setSessionCookie,
  TelegramAuthData,
  verifyTelegramAuthData
} from '@/lib/services/auth';
import { completeVerifiedTelegramAuth } from '@/lib/services/telegramAuthSession';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getRuntimeEnv, CloudflareEnv } from '@/lib/env';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody } from '@/lib/services/validation';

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
      error: 'Missing required Telegram Login Widget fields (id, auth_date, hash).'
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
      error: verification.error || 'Invalid Telegram Login Widget HMAC-SHA256 signature.'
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
    return NextResponse.redirect(`${appUrl}/?tab=member&auth_method=telegram_widget`);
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
    [key: string]: unknown;
  }>(req);

  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }

  const body = parsed.data;
  if (typeof body['id_token'] === 'string' || typeof body['idToken'] === 'string') {
    return NextResponse.json(
      {
        success: false,
        error: 'Legacy Telegram OIDC token sign-in is disabled. Sign in using Telegram Login Widget HMAC-SHA256 verification.'
      },
      { status: 410 }
    );
  }

  const authOptions = {
    intent: body.intent,
    returnTo: body.returnTo,
    entryTicket: body.entryTicket,
    inviteCode: body.inviteCode
  };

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
