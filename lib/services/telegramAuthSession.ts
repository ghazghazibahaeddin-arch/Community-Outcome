// Community OS — Shared Verified Telegram Identity, Persistent Session & Community Routing
import { NextRequest } from 'next/server';
import {
  dbOperations,
  ensureDatabaseHydrated,
  getDatabase,
  persistDatabaseNow,
  saveDatabase
} from '@/lib/db/store';
import { createSession, getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import {
  TELEGRAM_PENDING_TICKET_COOKIE_NAME,
  verifyCookiePayload
} from '@/lib/services/securityConfig';
import { CloudflareEnv } from '@/lib/env';
import { getClientIp } from '@/lib/services/rateLimit';
import { sanitizeReturnTo } from '@/lib/services/validation';
import { User } from '@/lib/types';

export function resolvePendingEntryTicket(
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

export interface VerifiedTelegramIdentityInput {
  telegramId: string;
  username?: string;
  displayName: string;
  photoUrl?: string;
}

export type CompleteTelegramAuthResult =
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
  | { ok: false; status: number; error: string };

export async function completeVerifiedTelegramAuth(
  req: NextRequest,
  env: CloudflareEnv,
  identity: VerifiedTelegramIdentityInput,
  options: {
    intent?: 'owner' | 'member';
    returnTo?: string;
    entryTicket?: string;
    inviteCode?: string;
  } = {}
): Promise<CompleteTelegramAuthResult> {
  const telegramId = String(identity.telegramId || '').trim();
  if (!/^\d+$/.test(telegramId)) {
    return {
      ok: false,
      status: 400,
      error: 'Invalid numeric Telegram user identifier.'
    };
  }

  const username = identity.username?.replace(/^@/, '').trim() || undefined;
  const displayName = identity.displayName.trim() || username || `tg_${telegramId}`;
  const photoUrl =
    identity.photoUrl && /^https:\/\//i.test(identity.photoUrl.trim())
      ? identity.photoUrl.trim()
      : undefined;

  await ensureDatabaseHydrated(env, { scope: 'auth' });
  const db = getDatabase();
  if (!db.users) db.users = [];
  if (!db.externalAuthAccounts) db.externalAuthAccounts = [];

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
    if (photoUrl && user.avatar?.includes('picsum.photos')) {
      user.avatar = photoUrl;
    }
  } else {
    // Case 2: Unauthenticated login — strictly match by verified numeric telegramId ONLY
    user = dbOperations.findUserByExternalIdentity('telegram', telegramId);
    if (!user) {
      const newUserId = `usr_tg_${telegramId}`;
      const now = new Date().toISOString();
      const newUser: User = {
        id: newUserId,
        name: displayName,
        email: `tg_${telegramId}@telegram.local`,
        avatar: photoUrl || `https://picsum.photos/seed/${newUserId}/200/200`,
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
          skills: [
            {
              id: 'sk_tg',
              name: 'Telegram Operations',
              level: 'intermediate',
              verified: true,
              endorsementsCount: 1
            }
          ],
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
      const linkRes = dbOperations.linkPlatformIdentity(
        user.id,
        'telegram',
        telegramId,
        username || displayName
      );
      if (linkRes && 'error' in linkRes) {
        return { ok: false, status: 409, error: linkRes.error };
      }
      if (photoUrl && user.avatar?.includes('picsum.photos')) {
        user.avatar = photoUrl;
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
  const persistRes = await persistDatabaseNow(env, { scope: 'auth' });
  if (!persistRes.ok) {
    return {
      ok: false,
      status: 503,
      error: persistRes.error || 'Unable to persist Telegram session to production database.'
    };
  }

  const ownedComms = (db.communities || []).filter((c) => c.ownerId === user!.id);
  const ownsAnyCommunity = ownedComms.length > 0;
  const linkedTgIds = new Set<string>();
  for (const c of ownedComms) {
    if (c.telegramConfig?.groupId) linkedTgIds.add(String(c.telegramConfig.groupId));
    for (const g of c.connectedTelegramGroups || []) {
      if (g.groupId) linkedTgIds.add(String(g.groupId));
    }
  }
  const hasUnlinkedDiscoveredTg = (db.botConversationStates || []).some(
    (s) =>
      s.platform === 'telegram' &&
      s.externalUserId === '__discovered_chat__' &&
      Number(s.chatId) < 0 &&
      !linkedTgIds.has(String(s.chatId))
  );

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
    if (linkedExisting && !/[?&]connected=/.test(safeReturnTo)) {
      const joiner = safeReturnTo.includes('?') ? '&' : '?';
      nextUrl = `${safeReturnTo}${joiner}connected=telegram`;
    } else {
      nextUrl = safeReturnTo;
    }
  } else if (inviteCode) {
    nextUrl = `/?tab=member&invite=${encodeURIComponent(inviteCode)}&login_success=true&provider=telegram`;
  } else if (intent === 'owner' && !ownsAnyCommunity) {
    nextUrl = `/?tab=owner&onboarding=owner&login_success=true&provider=telegram`;
  } else if (intent === 'owner' && (ownedComms.length > 1 || hasUnlinkedDiscoveredTg)) {
    nextUrl = `/?tab=owner&onboarding=pick_owned&login_success=true&provider=telegram`;
  } else if (intent === 'owner' && ownedComms.length === 1) {
    nextUrl = `/?tab=owner&communityId=${encodeURIComponent(ownedComms[0].id)}&login_success=true&provider=telegram`;
  } else if (routingHint === 'single_community' && activeCommunityId) {
    nextUrl = `/?tab=member&communityId=${encodeURIComponent(activeCommunityId)}&discovery=auto&login_success=true&provider=telegram`;
  } else if (routingHint === 'select_community') {
    nextUrl = `/?tab=member&discovery=select&login_success=true&provider=telegram`;
  } else {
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
