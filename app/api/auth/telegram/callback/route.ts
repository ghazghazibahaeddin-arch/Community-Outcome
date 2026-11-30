import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow, saveDatabase } from '@/lib/db/store';
import {
  createSession,
  getAuthenticatedUserFromRequest,
  setSessionCookie
} from '@/lib/services/auth';
import {
  getVerifiedAppUrl,
  TELEGRAM_PENDING_TICKET_COOKIE_NAME,
  verifyCookiePayload
} from '@/lib/services/securityConfig';
import {
  exchangeTelegramAuthorizationCode,
  TelegramOidcSessionState,
  TELEGRAM_OIDC_COOKIE_NAME,
  verifyTelegramIdToken
} from '@/lib/services/telegramOidc';
import { User } from '@/lib/types';
import { getRuntimeEnv } from '@/lib/env';
import { sanitizeReturnTo } from '@/lib/services/validation';

/**
 * Handles the official Telegram OpenID Connect (OIDC) callback.
 * 1. Validates CSRF state against the stored HttpOnly cookie.
 * 2. Exchanges authorization code with PKCE code_verifier.
 * 3. Verifies Telegram ID Token JWT via RS256 JWKS, checks issuer, audience, exp, and nonce.
 * 4. Strictly separates Telegram Identity (external_auth_accounts) from Community OS account & membership.
 * 5. Resumes group-entry verification ticket if initiated from /hub, or routes using verified memberships only.
 */
export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const errorParam = url.searchParams.get('error');

  if (errorParam) {
    const errorDesc = url.searchParams.get('error_description') || errorParam;
    return NextResponse.redirect(
      `${appUrl}/?auth_error=${encodeURIComponent(`Telegram login error: ${errorDesc}`)}`
    );
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${appUrl}/?auth_error=${encodeURIComponent('Missing code or state in Telegram OIDC callback')}`
    );
  }

  const cookieValue = req.cookies.get(TELEGRAM_OIDC_COOKIE_NAME)?.value;
  if (!cookieValue) {
    return NextResponse.redirect(
      `${appUrl}/?auth_error=${encodeURIComponent('Missing Telegram OIDC state cookie or session expired')}`
    );
  }

  let sessionState: TelegramOidcSessionState;
  try {
    sessionState = JSON.parse(cookieValue);
  } catch {
    return NextResponse.redirect(
      `${appUrl}/?auth_error=${encodeURIComponent('Corrupted Telegram OIDC state cookie')}`
    );
  }

  if (sessionState.state !== state) {
    return NextResponse.redirect(
      `${appUrl}/?auth_error=${encodeURIComponent('Telegram OIDC state mismatch (possible CSRF attack)')}`
    );
  }

  if (Date.now() - sessionState.createdAt > 10 * 60 * 1000) {
    return NextResponse.redirect(
      `${appUrl}/?auth_error=${encodeURIComponent('Telegram OIDC session has expired')}`
    );
  }

  const exchangeResult = await exchangeTelegramAuthorizationCode(
    {
      code,
      codeVerifier: sessionState.codeVerifier,
      redirectUri: sessionState.redirectUri
    },
    env
  );

  if (!exchangeResult.success || !exchangeResult.idToken) {
    return NextResponse.redirect(
      `${appUrl}/?auth_error=${encodeURIComponent(exchangeResult.error || 'Failed to exchange authorization code')}`
    );
  }

  const tokenVerification = await verifyTelegramIdToken(
    exchangeResult.idToken,
    sessionState.nonce,
    sessionState.clientId,
    env
  );

  if (!tokenVerification.valid || !tokenVerification.payload) {
    return NextResponse.redirect(
      `${appUrl}/?auth_error=${encodeURIComponent(tokenVerification.error || 'Invalid Telegram ID Token')}`
    );
  }

  const payload = tokenVerification.payload;
  const telegramSub = String(payload.sub || '').trim();
  const username = payload.preferred_username || payload.username;
  const displayName =
    payload.name || [payload.given_name, payload.family_name].filter(Boolean).join(' ') || username || `tg_${telegramSub}`;

  await ensureDatabaseHydrated(env);
  const db = getDatabase();
  if (!db.users) db.users = [];
  if (!db.externalAuthAccounts) db.externalAuthAccounts = [];

  const intent: 'owner' | 'member' = sessionState.intent === 'owner' ? 'owner' : 'member';
  const clearOidcCookie = (res: NextResponse) => {
    res.cookies.set({
      name: TELEGRAM_OIDC_COOKIE_NAME,
      value: '',
      path: '/',
      maxAge: 0
    });
    return res;
  };

  // Resolve pending group entry ticket if present in returnTo or signed cookie
  let safeReturnTo = sessionState.returnTo ? sanitizeReturnTo(sessionState.returnTo, '') : '';
  if (!safeReturnTo) {
    const pendingRaw = req.cookies.get(TELEGRAM_PENDING_TICKET_COOKIE_NAME)?.value;
    const pending = verifyCookiePayload<{ ticket?: string; createdAt?: number }>(pendingRaw, env);
    if (pending?.ticket && (!pending.createdAt || Date.now() - pending.createdAt < 10 * 60 * 1000)) {
      safeReturnTo = `/api/auth/telegram/entry?ticket=${encodeURIComponent(pending.ticket)}`;
    }
  }

  // Case 1: Logged-in user linking personal Telegram identity
  const existingSessionUser = await getAuthenticatedUserFromRequest(req);
  if (existingSessionUser) {
    const linkRes = dbOperations.linkPlatformIdentity(
      existingSessionUser.id,
      'telegram',
      telegramSub,
      username || displayName
    );
    if (linkRes && 'error' in linkRes) {
      return clearOidcCookie(
        NextResponse.redirect(`${appUrl}/?auth_error=${encodeURIComponent(linkRes.error)}`)
      );
    }
    if (linkRes) {
      await persistDatabaseNow(env);
      const discovery = dbOperations.getMemberDiscoveryContext(existingSessionUser.id);
      const discoveryFlag =
        discovery.verifiedCommunities.length === 1
          ? `discovery=auto&communityId=${encodeURIComponent(discovery.verifiedCommunities[0].community.id)}`
          : discovery.verifiedCommunities.length > 1
            ? 'discovery=select'
            : 'discovery=none';
      const targetQuery =
        intent === 'owner'
          ? 'tab=owner&section=connect&connected=telegram'
          : `tab=member&subtab=communities&connected=telegram&${discoveryFlag}`;
      const destinationUrl = safeReturnTo ? `${appUrl}${safeReturnTo}` : `${appUrl}/?${targetQuery}`;
      return clearOidcCookie(NextResponse.redirect(destinationUrl));
    }
  }

  // Case 2: Unauthenticated login — strictly match by verified external_auth_accounts / provider user ID ONLY
  // NEVER match accounts by username similarity!
  let user = dbOperations.findUserByExternalIdentity('telegram', telegramSub);

  if (!user) {
    const newUserId = `usr_tg_${telegramSub.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const now = new Date().toISOString();

    const newUser: User = {
      id: newUserId,
      name: displayName,
      email: `tg_${telegramSub.replace(/[^a-zA-Z0-9_-]/g, '')}@telegram.local`,
      avatar: payload.picture || `https://picsum.photos/seed/${newUserId}/200/200`,
      bio: 'Verified Telegram community member.',
      platformRole: 'user',
      createdAt: now,
      identities: {
        telegramId: telegramSub,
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
      id: `ext_telegram_${telegramSub}`,
      userId: newUser.id,
      provider: 'telegram',
      providerUserId: telegramSub,
      providerUsername: username || displayName,
      linkedAt: now,
      lastAuthenticatedAt: now
    });
    saveDatabase(db);
    user = newUser;
  } else {
    dbOperations.linkPlatformIdentity(user.id, 'telegram', telegramSub, username || displayName);
  }

  const session = createSession(user.id, req.headers.get('user-agent') || undefined);
  await persistDatabaseNow(env);

  const ownsAnyCommunity = (db.communities || []).some((c) => c.ownerId === user!.id);
  const discovery = dbOperations.getMemberDiscoveryContext(user.id);

  let destinationUrl: string;
  if (safeReturnTo) {
    destinationUrl = `${appUrl}${safeReturnTo}`;
  } else if (intent === 'owner' && ownsAnyCommunity) {
    destinationUrl = `${appUrl}/?tab=owner&login_success=true&provider=telegram`;
  } else if (intent === 'owner' && !ownsAnyCommunity) {
    destinationUrl = `${appUrl}/?tab=member&discovery=none&onboarding=owner&login_success=true&provider=telegram`;
  } else if (discovery.verifiedCommunities.length === 1) {
    destinationUrl = `${appUrl}/?tab=member&communityId=${encodeURIComponent(discovery.verifiedCommunities[0].community.id)}&discovery=auto&login_success=true&provider=telegram`;
  } else if (discovery.verifiedCommunities.length > 1) {
    destinationUrl = `${appUrl}/?tab=member&discovery=select&login_success=true&provider=telegram`;
  } else {
    // Direct website TG login with 0 verified communities: NEVER guess a group!
    destinationUrl = `${appUrl}/?tab=member&discovery=none&login_success=true&provider=telegram`;
  }

  const redirectRes = NextResponse.redirect(destinationUrl);
  setSessionCookie(redirectRes, session.token, { isCrossSite: false, req });
  return clearOidcCookie(redirectRes);
}
