import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow, saveDatabase } from '@/lib/db/store';
import {
  createSession,
  getAuthenticatedUserFromRequest,
  setSessionCookie,
  TelegramAuthData,
  verifyTelegramAuthData
} from '@/lib/services/auth';
import {
  getVerifiedAppUrl,
  TELEGRAM_PENDING_TICKET_COOKIE_NAME,
  verifyCookiePayload
} from '@/lib/services/securityConfig';
import { getRuntimeEnv, CloudflareEnv } from '@/lib/env';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody, sanitizeReturnTo } from '@/lib/services/validation';
import { User } from '@/lib/types';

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

function resolvePendingEntryTicket(
  req: NextRequest,
  explicitTicket: string | undefined,
  env: CloudflareEnv
): string | null {
  const cleanExplicit = (explicitTicket || '').trim();
  if (cleanExplicit) return cleanExplicit;

  const pendingRaw = req.cookies.get(TELEGRAM_PENDING_TICKET_COOKIE_NAME)?.value;
  const pending = verifyCookiePayload<{ ticket?: string; createdAt?: number }>(pendingRaw, env);
  if (pending?.ticket && (!pending.createdAt || Date.now() - pending.createdAt < 10 * 60 * 1000)) {
    return pending.ticket.trim();
  }
  return null;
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
): Promise<
  | {
      ok: true;
      user: User;
      rawToken: string;
      expiresAt: string;
      nextUrl: string;
      linkedExisting: boolean;
      discovery: {
        routingHint: 'single_community' | 'select_community' | 'no_community';
        activeCommunityId: string | null;
        verifiedCommunitiesCount: number;
      };
    }
  | { ok: false; status: number; error: string }
> {
  const botToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken) {
    return {
      ok: false,
      status: 503,
      error: 'Telegram Bot token is not configured in the server runtime environment.'
    };
  }

  if (!rawAuthData || rawAuthData.id === undefined || rawAuthData.auth_date === undefined || !rawAuthData.hash) {
    return {
      ok: false,
      status: 400,
      error: 'Missing required Telegram Login Widget fields (id, auth_date, hash).'
    };
  }

  const parsedId = Number(rawAuthData.id);
  const parsedAuthDate = Number(rawAuthData.auth_date);
  if (!Number.isSafeInteger(parsedId) || parsedId <= 0 || !Number.isSafeInteger(parsedAuthDate) || parsedAuthDate <= 0) {
    return {
      ok: false,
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
      ok: false,
      status: 401,
      error: verification.error || 'Invalid Telegram Login Widget signature.'
    };
  }

  await ensureDatabaseHydrated(env);
  const db = getDatabase();
  if (!db.users) db.users = [];
  if (!db.externalAuthAccounts) db.externalAuthAccounts = [];

  const telegramId = String(parsedId);
  const username = normalizedPayload.username?.replace(/^@/, '').trim() || undefined;
  const displayName =
    [normalizedPayload.first_name, normalizedPayload.last_name].filter(Boolean).join(' ').trim() ||
    username ||
    `tg_${telegramId}`;

  const intent: 'owner' | 'member' = options.intent === 'owner' ? 'owner' : 'member';
  const safeReturnTo = options.returnTo ? sanitizeReturnTo(options.returnTo, '') : '';
  const pendingTicket = resolvePendingEntryTicket(req, options.entryTicket, env);
  const inviteCode = (options.inviteCode || '').trim();

  // Case 1: Logged-in user linking their personal Telegram identity
  const existingSessionUser = await getAuthenticatedUserFromRequest(req, env);
  let user: User | null = null;
  let linkedExisting = false;

  if (existingSessionUser) {
    const linkRes = dbOperations.linkPlatformIdentity(
      existingSessionUser.id,
      'telegram',
      telegramId,
      username || displayName
    );
    if (linkRes && 'error' in linkRes) {
      return {
        ok: false,
        status: 409,
        error: linkRes.error
      };
    }
    user = existingSessionUser;
    linkedExisting = true;
    if (normalizedPayload.photo_url && user.avatar?.includes('picsum.photos')) {
      user.avatar = normalizedPayload.photo_url;
    }
  } else {
    // Case 2: Unauthenticated login — strictly match by verified numeric telegramId ONLY (never username guessing!)
    user = dbOperations.findUserByExternalIdentity('telegram', telegramId);
    if (!user) {
      const newUserId = `usr_tg_${telegramId}`;
      const now = new Date().toISOString();
      const newUser: User = {
        id: newUserId,
        name: displayName,
        email: `tg_${telegramId}@telegram.local`,
        avatar: normalizedPayload.photo_url || `https://picsum.photos/seed/${newUserId}/200/200`,
        bio: 'Verified Telegram community member.',
        platformRole: 'user',
        createdAt: now,
        identities: {
          telegramId,
          telegramUsername: username,
          linkedAt: now
        },
        passport: {
          displayName,
          biography: 'Verified Telegram community contributor.',
          skills: [{ id: 'sk_tg', name: 'Telegram Operations', level: 'intermediate', verified: true, endorsementsCount: 1 }],
          interests: ['Decentralized Communities', 'Collaboration'],
          languages: ['English'],
          collaborationPreferences: 'Available for community tasks and verification.',
          portfolioLinks: [],
          isPublic: true
        },
        privacy: {
          showBio: true,
          showSkills: true,
          showVerifiedOnly: false,
          allowDiscovery: true,
          allowCrossCommunitySharing: false,
          shareableRecordIds: []
        }
      };
      db.users.push(newUser);
      db.externalAuthAccounts.push({
        id: `ext_telegram_${telegramId}`,
        userId: newUser.id,
        provider: 'telegram',
        providerUserId: telegramId,
        providerUsername: username || displayName,
        linkedAt: now,
        lastAuthenticatedAt: now
      });
      saveDatabase(db);
      user = newUser;
    } else {
      const linkRes = dbOperations.linkPlatformIdentity(user.id, 'telegram', telegramId, username || displayName);
      if (linkRes && 'error' in linkRes) {
        return { ok: false, status: 409, error: linkRes.error };
      }
      if (normalizedPayload.photo_url && user.avatar?.includes('picsum.photos')) {
        user.avatar = normalizedPayload.photo_url;
      }
    }
  }

  const clientIp = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || undefined;
  const session = createSession(user.id, userAgent, clientIp, {
    provider: 'telegram',
    externalUserId: telegramId,
    env
  });
  const persistRes = await persistDatabaseNow(env);
  if (!persistRes.ok) {
    return {
      ok: false,
      status: 503,
      error: persistRes.error || 'Unable to persist Telegram session to production database.'
    };
  }

  const ownsAnyCommunity = (db.communities || []).some((c) => c.ownerId === user!.id);
  const discovery = dbOperations.getMemberDiscoveryContext(user.id);
  const routingHint =
    discovery.verifiedCommunities.length === 1
      ? 'single_community'
      : discovery.verifiedCommunities.length > 1
        ? 'select_community'
        : 'no_community';
  const activeCommunityId =
    discovery.verifiedCommunities.length === 1 ? discovery.verifiedCommunities[0].community.id : null;

  let nextUrl: string;
  if (pendingTicket) {
    nextUrl = `/api/auth/telegram/entry?ticket=${encodeURIComponent(pendingTicket)}`;
  } else if (safeReturnTo) {
    nextUrl = safeReturnTo;
  } else if (inviteCode) {
    nextUrl = `/?tab=member&invite=${encodeURIComponent(inviteCode)}&login_success=true&provider=telegram`;
  } else if (intent === 'owner' && ownsAnyCommunity) {
    nextUrl = `/?tab=owner&login_success=true&provider=telegram`;
  } else if (intent === 'owner' && !ownsAnyCommunity) {
    nextUrl = `/?tab=member&discovery=none&onboarding=owner&login_success=true&provider=telegram`;
  } else if (routingHint === 'single_community' && activeCommunityId) {
    nextUrl = `/?tab=member&communityId=${encodeURIComponent(activeCommunityId)}&discovery=auto&login_success=true&provider=telegram`;
  } else if (routingHint === 'select_community') {
    nextUrl = `/?tab=member&discovery=select&login_success=true&provider=telegram`;
  } else {
    // Direct login without group context & zero memberships: show clean empty / Join a Community state
    nextUrl = `/?tab=member&discovery=none&login_success=true&provider=telegram`;
  }

  return {
    ok: true,
    user,
    rawToken: session.rawToken,
    expiresAt: session.expiresAt,
    nextUrl,
    linkedExisting,
    discovery: {
      routingHint,
      activeCommunityId,
      verifiedCommunitiesCount: discovery.verifiedCommunities.length
    }
  };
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
  }>(req);

  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }

  const body = parsed.data;
  const widgetPayload: Partial<TelegramAuthData> = body.authData || {
    id: body.id !== undefined ? Number(body.id) : undefined,
    first_name: body.first_name,
    last_name: body.last_name,
    username: body.username,
    photo_url: body.photo_url,
    auth_date: body.auth_date !== undefined ? Number(body.auth_date) : undefined,
    hash: body.hash
  };

  const outcome = await handleTelegramWidgetAuth(req, env, widgetPayload, {
    intent: body.intent,
    returnTo: body.returnTo,
    entryTicket: body.entryTicket,
    inviteCode: body.inviteCode
  });

  if (!outcome.ok) {
    return NextResponse.json({ success: false, error: outcome.error }, { status: outcome.status });
  }

  const res = NextResponse.json({
    success: true,
    user: outcome.user,
    sessionToken: outcome.rawToken,
    linkedExisting: outcome.linkedExisting,
    discovery: outcome.discovery,
    nextUrl: outcome.nextUrl
  });

  setSessionCookie(res, outcome.rawToken, { req, expiresAt: outcome.expiresAt });
  return res;
}
