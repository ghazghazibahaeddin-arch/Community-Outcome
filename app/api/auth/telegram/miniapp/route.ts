// Community OS — Telegram Mini App (WebApp) InitData Cryptographic Auth & Session Bridge
import { NextRequest, NextResponse } from 'next/server';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { setSessionCookie } from '@/lib/services/auth';
import { completeVerifiedTelegramAuth } from '@/lib/services/telegramAuthSession';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody } from '@/lib/services/validation';
import { trackMonthlyActiveMemberForCommunity } from '@/lib/services/subscriptionService';
import { persistDatabaseNow } from '@/lib/db/store';

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyTelegramMiniAppInitData(
  initData: string,
  botToken: string,
  maxAgeSeconds = 86400
): Promise<
  | {
      ok: true;
      user: {
        id: string;
        username?: string;
        firstName?: string;
        lastName?: string;
        languageCode?: string;
        photoUrl?: string;
      };
      authDate: number;
      startParam?: string;
    }
  | { ok: false; error: string; status: number }
> {
  const cleanData = String(initData || '').trim();
  const cleanToken = String(botToken || '').trim();
  if (!cleanData) {
    return { ok: false, error: 'Missing Telegram Mini App initData payload.', status: 400 };
  }
  if (!cleanToken) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN is not configured on the server.', status: 503 };
  }

  const params = new URLSearchParams(cleanData);
  const providedHash = (params.get('hash') || '').trim().toLowerCase();
  if (!providedHash || !/^[0-9a-f]{64}$/.test(providedHash)) {
    return { ok: false, error: 'Malformed or missing initData HMAC hash.', status: 401 };
  }

  const authDateRaw = params.get('auth_date');
  const authDate = Number(authDateRaw);
  if (!Number.isFinite(authDate) || authDate <= 0) {
    return { ok: false, error: 'Invalid initData auth_date timestamp.', status: 401 };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec - authDate > maxAgeSeconds) {
    return {
      ok: false,
      error: 'Telegram Mini App session expired. Close and reopen the Mini App from Telegram.',
      status: 401
    };
  }
  if (authDate - nowSec > 300) {
    return { ok: false, error: 'Invalid future initData auth_date timestamp.', status: 401 };
  }

  const entries: string[] = [];
  params.forEach((value, key) => {
    if (key !== 'hash') {
      entries.push(`${key}=${value}`);
    }
  });
  entries.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const dataCheckString = entries.join('\n');

  const enc = new TextEncoder();
  const webAppKey = await crypto.subtle.importKey(
    'raw',
    enc.encode('WebAppData'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const secretKeyBytes = await crypto.subtle.sign('HMAC', webAppKey, enc.encode(cleanToken));
  const secretKey = await crypto.subtle.importKey(
    'raw',
    secretKeyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const calculatedHash = toHex(await crypto.subtle.sign('HMAC', secretKey, enc.encode(dataCheckString)));

  if (!constantTimeEqualHex(calculatedHash, providedHash)) {
    return { ok: false, error: 'Invalid Telegram Mini App cryptographic signature.', status: 401 };
  }

  const rawUser = params.get('user');
  if (!rawUser) {
    return { ok: false, error: 'Missing verified Telegram user object inside initData.', status: 400 };
  }

  let parsedUser: any;
  try {
    parsedUser = JSON.parse(rawUser);
  } catch {
    return { ok: false, error: 'Malformed Telegram user JSON in initData.', status: 400 };
  }

  const tgId = String(parsedUser?.id || '').trim();
  if (!/^\d+$/.test(tgId)) {
    return { ok: false, error: 'Missing numeric Telegram user ID in initData.', status: 400 };
  }

  return {
    ok: true,
    authDate,
    startParam: params.get('start_param') || undefined,
    user: {
      id: tgId,
      username: parsedUser?.username ? String(parsedUser.username) : undefined,
      firstName: parsedUser?.first_name ? String(parsedUser.first_name) : undefined,
      lastName: parsedUser?.last_name ? String(parsedUser.last_name) : undefined,
      languageCode: parsedUser?.language_code ? String(parsedUser.language_code) : undefined,
      photoUrl: parsedUser?.photo_url ? String(parsedUser.photo_url) : undefined
    }
  };
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const clientIp = getClientIp(req);
  const rl = await checkRateLimitAsync({ key: `auth_tg_miniapp:${clientIp}`, limit: 40, windowMs: 60_000 }, env);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many Mini App authentication requests.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
  }

  const parsed = await safeParseJsonBody<{
    initData?: string;
    communityId?: string;
    inviteCode?: string;
  }>(req);

  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }

  const initData = String(parsed.data?.initData || '').trim();
  const verification = await verifyTelegramMiniAppInitData(initData, env.TELEGRAM_BOT_TOKEN || '');
  if (!verification.ok) {
    return NextResponse.json(
      { success: false, error: verification.error },
      { status: verification.status }
    );
  }

  const displayName =
    [verification.user.firstName, verification.user.lastName].filter(Boolean).join(' ').trim() ||
    verification.user.username ||
    `tg_${verification.user.id}`;

  const outcome = await completeVerifiedTelegramAuth(
    req,
    env,
    {
      telegramId: verification.user.id,
      username: verification.user.username,
      displayName,
      photoUrl: verification.user.photoUrl
    },
    {
      intent: 'member',
      inviteCode: parsed.data?.inviteCode
    }
  );

  if (!outcome.ok) {
    return NextResponse.json({ success: false, error: outcome.error }, { status: outcome.status });
  }

  const requestedCommunityId =
    String(parsed.data?.communityId || verification.startParam || '').trim() ||
    outcome.discovery.activeCommunityId ||
    '';

  if (requestedCommunityId) {
    await trackMonthlyActiveMemberForCommunity({
      communityId: requestedCommunityId,
      userId: outcome.user.id,
      platform: 'telegram',
      externalUserId: verification.user.id,
      explicitEnv: env
    }).catch(() => {});
  }

  await persistDatabaseNow(env, { scope: 'auth' });

  const res = NextResponse.json({
    success: true,
    authMethod: 'telegram_miniapp_initdata',
    user: outcome.user,
    languageCode: verification.user.languageCode || 'en',
    communityId: requestedCommunityId || outcome.discovery.activeCommunityId,
    discovery: outcome.discovery
  });
  setSessionCookie(res, outcome.rawToken, { req, expiresAt: outcome.expiresAt });
  return res;
}
