// Community OS — Discord OAuth Installation & Identity Callback Route
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow, saveDatabase } from '@/lib/db/store';
import { createSession, getAuthenticatedUserFromRequest, getUserRoleInCommunity, isHttpsRequest, setSessionCookie } from '@/lib/services/auth';
import {
  DISCORD_DISCOVERY_COOKIE_NAME,
  DISCORD_OAUTH_COOKIE_NAME,
  getDiscordRedirectUri,
  getVerifiedAppUrl,
  signCookiePayload,
  verifyCookiePayload
} from '@/lib/services/securityConfig';
import { sanitizeReturnTo } from '@/lib/services/validation';
import {
  MEMBER_CAPACITY_MESSAGE,
  trackMonthlyActiveMemberForCommunity,
  verifyCommunityEntitlement
} from '@/lib/services/subscriptionService';
import { User } from '@/lib/types';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { getClientIp } from '@/lib/services/rateLimit';
import { inspectDiscordGuildPermissions } from '@/lib/services/botDomainService';

interface DiscordUserGuild {
  id: string;
  name?: string;
  owner?: boolean;
  permissions?: string;
}

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const guildId = url.searchParams.get('guild_id');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');
  const errorDescription = url.searchParams.get('error_description');

  const appUrl = getVerifiedAppUrl(env);
  const discordApiBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').trim().replace(/\/$/, '');
  const discordOauthBase = (env.DISCORD_OAUTH_BASE_URL || 'https://discord.com').trim().replace(/\/$/, '');
  const discordTokenEndpoint =
    env.DISCORD_API_BASE_URL ? `${discordApiBase}/oauth2/token` : `${discordOauthBase}/api/oauth2/token`;

  if (error) {
    const errMessage = errorDescription || error || 'Discord authorization was cancelled or denied';
    return NextResponse.redirect(`${appUrl}/?discord_error=${encodeURIComponent(errMessage)}`);
  }

  if (!state || !state.startsWith('os_discord_')) {
    return NextResponse.redirect(
      `${appUrl}/?discord_error=${encodeURIComponent('Invalid or missing OAuth state security parameter')}`
    );
  }

  // Validate CSRF state against HttpOnly cookie
  const rawCookie = req.cookies.get(DISCORD_OAUTH_COOKIE_NAME)?.value;
  let storedStateObj: {
    state?: string;
    mode?: string;
    intent?: string;
    codeVerifier?: string;
    communityId?: string;
    createNew?: boolean;
    guildId?: string;
    returnTo?: string;
    createdAt?: number;
  } | null = null;
  if (rawCookie) {
    storedStateObj = verifyCookiePayload<{
      state?: string;
      mode?: string;
      intent?: string;
      codeVerifier?: string;
      communityId?: string;
      createNew?: boolean;
      guildId?: string;
      returnTo?: string;
      createdAt?: number;
    }>(rawCookie, env);
    if (!storedStateObj) {
      return NextResponse.redirect(
        `${appUrl}/?discord_error=${encodeURIComponent('Corrupted or tampered Discord OAuth state cookie')}`
      );
    }
    if (storedStateObj.state !== state) {
      return NextResponse.redirect(
        `${appUrl}/?discord_error=${encodeURIComponent('Discord OAuth CSRF state mismatch')}`
      );
    }
    if (storedStateObj.createdAt && Date.now() - storedStateObj.createdAt > 10 * 60 * 1000) {
      return NextResponse.redirect(
        `${appUrl}/?discord_error=${encodeURIComponent('Discord OAuth session has expired')}`
      );
    }
  } else {
    return NextResponse.redirect(
      `${appUrl}/?discord_error=${encodeURIComponent('Missing Discord OAuth state cookie or session expired')}`
    );
  }

  const isUserAuthMode = state.startsWith('os_discord_user_') || storedStateObj?.mode === 'user' || storedStateObj?.mode === 'user_oauth';
  const intent: 'owner' | 'member' =
    storedStateObj?.intent === 'owner' || state.includes('_owner_') ? 'owner' : 'member';
  await ensureDatabaseHydrated(env, { scope: 'auth' });
  const existingUser = await getAuthenticatedUserFromRequest(req, env);
  const db = getDatabase();

  const clearStateCookie = (res: NextResponse) => {
    res.cookies.set({ name: DISCORD_OAUTH_COOKIE_NAME, value: '', path: '/', maxAge: 0 });
    return res;
  };

  // User Identity + Guild Discovery OAuth Mode
  if (isUserAuthMode && code) {
    const clientId = (env.DISCORD_APPLICATION_ID || '').trim();
    const clientSecret = env.DISCORD_CLIENT_SECRET;
    const redirectUri = getDiscordRedirectUri(env);
    const isDevMock = env.NODE_ENV !== 'production' && code.startsWith('mock_');

    let discordUser: { id: string; username: string; global_name?: string; email?: string; verified?: boolean; avatar?: string } | null = null;
    let userGuilds: DiscordUserGuild[] = [];
    let oauthExchangeError: string | null = null;

    if (clientSecret && !clientId && !isDevMock) {
      oauthExchangeError = 'DISCORD_APPLICATION_ID is not configured in server runtime environment.';
    } else if (clientSecret && !isDevMock) {
      try {
        const tokenParams = new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret.trim(),
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri
        });
        if (storedStateObj?.codeVerifier) {
          tokenParams.set('code_verifier', storedStateObj.codeVerifier);
        }

        const tokenRes = await fetch(discordTokenEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: tokenParams.toString(),
          signal: AbortSignal.timeout(8000)
        });

        if (tokenRes.ok) {
          const tokenData = (await tokenRes.json()) as any;
          const bearerHeaders = { Authorization: `Bearer ${tokenData.access_token}` };
          const [userRes, guildsRes] = await Promise.all([
            fetch(`${discordApiBase}/users/@me`, { headers: bearerHeaders, signal: AbortSignal.timeout(8000) }),
            fetch(`${discordApiBase}/users/@me/guilds`, { headers: bearerHeaders, signal: AbortSignal.timeout(8000) })
          ]);
          if (userRes.ok) {
            discordUser = (await userRes.json()) as any;
          } else {
            oauthExchangeError = `Discord profile lookup failed (HTTP ${userRes.status})`;
          }
          if (!oauthExchangeError) {
            if (guildsRes.ok) {
              const rawGuilds = await guildsRes.json();
              userGuilds = Array.isArray(rawGuilds) ? rawGuilds : [];
            } else {
              oauthExchangeError = `Discord guild list permission ("guilds" scope) is required to discover your servers (HTTP ${guildsRes.status}).`;
            }
          }
        } else {
          const errText = await tokenRes.text().catch(() => '');
          oauthExchangeError = `Discord OAuth token exchange failed (HTTP ${tokenRes.status}): ${errText.slice(0, 180)}`;
        }
      } catch (e: any) {
        oauthExchangeError = `Discord OAuth network error: ${e?.message || 'unknown error'}`;
      }
    } else if (!clientSecret && !isDevMock) {
      oauthExchangeError = 'DISCORD_CLIENT_SECRET is not configured in server runtime environment.';
    }

    if (oauthExchangeError) {
      return clearStateCookie(NextResponse.redirect(`${appUrl}/?discord_error=${encodeURIComponent(oauthExchangeError)}`));
    }

    if (!discordUser && isDevMock) {
      discordUser = {
        id: `discord_${code.slice(0, 10)}`,
        username: `DiscordUser_${code.slice(0, 6)}`,
        email: `discord_${code.slice(0, 8)}@discord.local`,
        verified: true
      };
      userGuilds = [];
    }

    if (!discordUser || !discordUser.id) {
      return clearStateCookie(
        NextResponse.redirect(`${appUrl}/?discord_error=${encodeURIComponent('Unable to retrieve verified Discord user identity')}`)
      );
    }

    const discordDisplayName = discordUser.global_name || discordUser.username || `Discord_${discordUser.id}`;

    const setDiscoveryCookie = (res: NextResponse, userId: string, syncResult: ReturnType<typeof dbOperations.syncDiscordUserGuildMemberships>) => {
      const signedCookie = signCookiePayload(
        {
          userId,
          manageableGuilds: syncResult.manageableGuilds,
          unintegratedGuilds: syncResult.unintegratedGuilds,
          blockedOrRevoked: syncResult.blockedOrRevoked.map((b) => ({
            communityId: b.community.id,
            communityName: b.community.name,
            status: b.status,
            reason: b.reason
          })),
          createdAt: Date.now()
        },
        env
      );
      res.cookies.set({
        name: DISCORD_DISCOVERY_COOKIE_NAME,
        value: signedCookie,
        httpOnly: true,
        secure: isHttpsRequest(req),
        sameSite: 'lax',
        path: '/',
        maxAge: 1800
      });
    };

    // Case 1: Logged-in user is linking their personal Discord identity + syncing guild memberships
    if (existingUser) {
      const linkRes = dbOperations.linkPlatformIdentity(
        existingUser.id,
        'discord',
        discordUser.id,
        discordUser.username,
        {
          email: discordUser.email,
          verifiedEmail: discordUser.verified === true
        }
      );
      if (linkRes && 'error' in linkRes) {
        return clearStateCookie(
          NextResponse.redirect(`${appUrl}/?discord_error=${encodeURIComponent(linkRes.error)}`)
        );
      }

      const mamBlocked = new Map<string, string>();
      const scopeMamCache = new Map<string, { allowed: boolean; memberMessage?: string }>();
      const guildIdSet = new Set(userGuilds.map((g) => String(g.id || '').trim()).filter(Boolean));
      for (const comm of db.communities) {
        if (comm.ownerId === existingUser.id) continue;
        const matchedGuildIds = new Set<string>();
        if (comm.discordConfig?.connected && comm.discordConfig.serverId && guildIdSet.has(comm.discordConfig.serverId)) {
          matchedGuildIds.add(comm.discordConfig.serverId);
        }
        for (const s of comm.connectedDiscordServers || []) {
          if (s.serverId && guildIdSet.has(s.serverId)) matchedGuildIds.add(s.serverId);
        }
        if (matchedGuildIds.size === 0) continue;
        for (const matchedGuildId of matchedGuildIds) {
          const scopeKey = `discord:${matchedGuildId}`;
          const cacheKey = `${comm.id}::${scopeKey}`;
          let mamRes = scopeMamCache.get(cacheKey);
          if (!mamRes) {
            mamRes = await trackMonthlyActiveMemberForCommunity({
              communityId: comm.id,
              scopeKey,
              userId: existingUser.id,
              platform: 'discord',
              externalUserId: discordUser.id,
              explicitEnv: env
            });
            scopeMamCache.set(cacheKey, mamRes);
          }
          if (!mamRes.allowed) {
            mamBlocked.set(comm.id, mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE);
            break;
          }
        }
      }

      const sync = dbOperations.syncDiscordUserGuildMemberships(existingUser.id, discordUser.id, userGuilds, {
        mamBlockedCommunityIds: mamBlocked
      });
      const persistRes = await persistDatabaseNow(env, { scope: 'auth' });
      if (!persistRes.ok) {
        return clearStateCookie(
          NextResponse.redirect(`${appUrl}/?discord_error=${encodeURIComponent(persistRes.error || 'Failed to persist Discord connection to production database.')}`)
        );
      }

      const safeReturnTo = storedStateObj?.returnTo ? sanitizeReturnTo(storedStateObj.returnTo, '') : '';
      const discoveryFlag =
        sync.eligibleCommunities.length === 1
          ? `discovery=auto&communityId=${encodeURIComponent(sync.eligibleCommunities[0].id)}`
          : sync.eligibleCommunities.length > 1
            ? 'discovery=select'
            : 'discovery=none';
      const targetQuery =
        intent === 'owner'
          ? 'account_updated=discord_linked&tab=owner&section=connect'
          : `account_updated=discord_linked&tab=member&subtab=communities&${discoveryFlag}`;
      const res = NextResponse.redirect(safeReturnTo ? `${appUrl}${safeReturnTo}` : `${appUrl}/?${targetQuery}`);
      setDiscoveryCookie(res, existingUser.id, sync);
      return clearStateCookie(res);
    }

    // Case 2: Unauthenticated login — strictly resolve via external_auth_accounts / provider user ID,
    // or ONLY verified exact email match (NEVER username similarity!)
    let user = dbOperations.findUserByExternalIdentity('discord', discordUser.id);
    if (!user && discordUser.email && discordUser.verified === true) {
      const normalizedEmail = discordUser.email.trim().toLowerCase();
      const emailMatchedUser = db.users.find((u) => u.email.toLowerCase() === normalizedEmail);
      if (emailMatchedUser) {
        const authAcct = (db.authAccounts || []).find((a) => a.id === emailMatchedUser.id);
        // Require either verified AuthAccount or verified external profile — never bind unverified emails
        if (!authAcct || authAcct.emailVerified) {
          user = emailMatchedUser;
        }
      }
    }

    if (!user) {
      const newUserId = `usr_dc_${discordUser.id}`;
      const now = new Date().toISOString();
      const newUser: User = {
        id: newUserId,
        name: discordDisplayName,
        email: discordUser.email && discordUser.verified === true
          ? discordUser.email.trim().toLowerCase()
          : `discord_${discordUser.id}@discord.local`,
        avatar: discordUser.avatar
          ? `https://cdn.discordapp.com/avatars/${discordUser.id}/${discordUser.avatar}.png`
          : `https://picsum.photos/seed/${newUserId}/200/200`,
        bio: 'Discord verified community member.',
        platformRole: 'user',
        createdAt: now,
        identities: {
          discordId: discordUser.id,
          discordUsername: discordUser.username,
          linkedAt: now
        },
        passport: {
          displayName: discordDisplayName,
          biography: 'Verified Discord collaborator.',
          skills: [{ id: 'sk_discord', name: 'Discord Operations', level: 'intermediate', verified: true, endorsementsCount: 1 }],
          interests: ['Community Operations'],
          languages: ['English'],
          collaborationPreferences: 'Open to Discord and cross-platform projects.',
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
      if (!db.externalAuthAccounts) db.externalAuthAccounts = [];
      db.externalAuthAccounts.push({
        id: `ext_discord_${discordUser.id}`,
        userId: newUser.id,
        provider: 'discord',
        providerUserId: discordUser.id,
        providerUsername: discordUser.username,
        providerEmail: discordUser.email,
        verifiedEmail: discordUser.verified === true,
        linkedAt: now,
        lastAuthenticatedAt: now
      });
      saveDatabase(db);
      user = newUser;
    } else {
      const linkRes = dbOperations.linkPlatformIdentity(
        user.id,
        'discord',
        discordUser.id,
        discordUser.username,
        {
          email: discordUser.email,
          verifiedEmail: discordUser.verified === true
        }
      );
      if (linkRes && 'error' in linkRes) {
        return clearStateCookie(
          NextResponse.redirect(`${appUrl}/?discord_error=${encodeURIComponent(linkRes.error)}`)
        );
      }
    }

    // Reconcile verified guild memberships against active Community OS Discord servers with atomic MAM check
    const mamBlocked = new Map<string, string>();
    const scopeMamCache = new Map<string, { allowed: boolean; memberMessage?: string }>();
    const guildIdSet = new Set(userGuilds.map((g) => String(g.id || '').trim()).filter(Boolean));
    for (const comm of db.communities) {
      if (comm.ownerId === user.id) continue;
      const matchedGuildIds = new Set<string>();
      if (comm.discordConfig?.connected && comm.discordConfig.serverId && guildIdSet.has(comm.discordConfig.serverId)) {
        matchedGuildIds.add(comm.discordConfig.serverId);
      }
      for (const s of comm.connectedDiscordServers || []) {
        if (s.serverId && guildIdSet.has(s.serverId)) matchedGuildIds.add(s.serverId);
      }
      if (matchedGuildIds.size === 0) continue;
      for (const matchedGuildId of matchedGuildIds) {
        const scopeKey = `discord:${matchedGuildId}`;
        const cacheKey = `${comm.id}::${scopeKey}`;
        let mamRes = scopeMamCache.get(cacheKey);
        if (!mamRes) {
          mamRes = await trackMonthlyActiveMemberForCommunity({
            communityId: comm.id,
            scopeKey,
            userId: user.id,
            platform: 'discord',
            externalUserId: discordUser.id,
            explicitEnv: env
          });
          scopeMamCache.set(cacheKey, mamRes);
        }
        if (!mamRes.allowed) {
          mamBlocked.set(comm.id, mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE);
          break;
        }
      }
    }
    const sync = dbOperations.syncDiscordUserGuildMemberships(user.id, discordUser.id, userGuilds, {
      mamBlockedCommunityIds: mamBlocked
    });
    const session = createSession(user.id, req.headers.get('user-agent') || undefined, getClientIp(req), {
      provider: 'discord',
      externalUserId: discordUser.id,
      env
    });
    const persistRes = await persistDatabaseNow(env, { scope: 'auth' });
    if (!persistRes.ok) {
      return clearStateCookie(
        NextResponse.redirect(`${appUrl}/?discord_error=${encodeURIComponent(persistRes.error || 'Failed to persist Discord login session to production database.')}`)
      );
    }

    const ownedComms = (db.communities || []).filter((c) => c.ownerId === user!.id);
    const ownsAnyCommunity = ownedComms.length > 0;
    const hasUnlinkedManageableGuild = sync.manageableGuilds.some(
      (g) =>
        !db.communities.some(
          (c) =>
            c.ownerId === user!.id &&
            (c.discordConfig?.serverId === g.id || (c.connectedDiscordServers || []).some((s) => s.serverId === g.id))
        )
    );
    const memberDiscoveryCtx = dbOperations.getMemberDiscoveryContext(user.id);
    const totalVerifiedCount = memberDiscoveryCtx.verifiedCommunities.length;
    const safeReturnTo = storedStateObj?.returnTo ? sanitizeReturnTo(storedStateObj.returnTo, '') : '';

    let destination: string;
    if (safeReturnTo) {
      destination = `${appUrl}${safeReturnTo}`;
    } else if (intent === 'owner' && !ownsAnyCommunity) {
      destination = `${appUrl}/?tab=owner&onboarding=owner&provider=discord&connected_platform=discord&login_success=true`;
    } else if (intent === 'owner' && (ownedComms.length > 1 || hasUnlinkedManageableGuild || sync.manageableGuilds.length > 1)) {
      destination = `${appUrl}/?tab=owner&onboarding=pick_owned&provider=discord&connected_platform=discord&login_success=true`;
    } else if (intent === 'owner' && ownedComms.length === 1) {
      destination = `${appUrl}/?tab=owner&communityId=${encodeURIComponent(ownedComms[0].id)}&provider=discord&connected_platform=discord&login_success=true`;
    } else if (totalVerifiedCount > 1) {
      destination = `${appUrl}/?tab=member&discovery=select&provider=discord&connected_platform=discord&login_success=true`;
    } else if (sync.eligibleCommunities.length === 1) {
      destination = `${appUrl}/?tab=member&communityId=${encodeURIComponent(sync.eligibleCommunities[0].id)}&discovery=auto&provider=discord&connected_platform=discord&login_success=true`;
    } else if (totalVerifiedCount === 1) {
      destination = `${appUrl}/?tab=member&communityId=${encodeURIComponent(memberDiscoveryCtx.verifiedCommunities[0].community.id)}&discovery=auto&provider=discord&connected_platform=discord&login_success=true`;
    } else {
      destination = `${appUrl}/?tab=member&discovery=none&provider=discord&connected_platform=discord&login_success=true`;
    }

    const res = NextResponse.redirect(destination);
    setSessionCookie(res, session.rawToken, { isCrossSite: false, req, expiresAt: session.expiresAt });
    setDiscoveryCookie(res, user.id, sync);
    return clearStateCookie(res);
  }

  // Bot Server Installation Mode (guild_id returned) — STRICT owner verification & no fallback community
  if (guildId) {
    if (!existingUser) {
      return clearStateCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=owner&discord_error=${encodeURIComponent('Authentication required to complete Discord server installation.')}`
        )
      );
    }

    // Verify user actually manages this Discord guild (from signed OAuth discovery cookie or persisted manageable guilds)
    const discRaw = req.cookies.get(DISCORD_DISCOVERY_COOKIE_NAME)?.value;
    const discPayload = verifyCookiePayload<{
      userId?: string;
      manageableGuilds?: Array<{ id?: string }>;
      createdAt?: number;
    }>(discRaw, env);
    const hasCookieManage = Boolean(
      discPayload &&
        (!discPayload.userId || discPayload.userId === existingUser.id) &&
        (!discPayload.createdAt || Date.now() - discPayload.createdAt < 30 * 60 * 1000) &&
        Array.isArray(discPayload.manageableGuilds) &&
        discPayload.manageableGuilds.some((g) => String(g?.id || '').trim() === guildId)
    );
    const savedMg = (db.botConversationStates || []).find(
      (s) => s.platform === 'discord' && s.externalUserId === existingUser.id && s.chatId === '__manageable_guilds__'
    );
    const hasSavedManage = Boolean(
      Array.isArray(savedMg?.payload?.guilds) &&
        (savedMg!.payload!.guilds as Array<{ id?: string }>).some((g) => String(g?.id || '').trim() === guildId)
    );
    const alreadyOwnedLink = db.communities.some(
      (c) =>
        c.ownerId === existingUser.id &&
        (c.discordConfig?.serverId === guildId || (c.connectedDiscordServers || []).some((s) => s.serverId === guildId))
    );
    if (!hasCookieManage && !hasSavedManage && !alreadyOwnedLink && existingUser.platformRole !== 'platform_admin') {
      return clearStateCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=owner&section=connect&discord_error=${encodeURIComponent(
            'Unauthorized: you do not have verified Owner / Manage Server / Administrator permission on this Discord server.'
          )}`
        )
      );
    }

    const matchedCommunity = storedStateObj?.communityId
      ? db.communities.find((c) => c.id === storedStateObj.communityId)
      : undefined;

    // If owner chose createNew flow (no target community yet), verify bot presence and persist pending guild selection for explicit Link vs Create confirmation
    if (!matchedCommunity && storedStateObj?.createNew) {
      const token = (env.DISCORD_BOT_TOKEN || '').trim();
      const appId = (env.DISCORD_APPLICATION_ID || '').trim();
      if (!token || !appId) {
        return clearStateCookie(
          NextResponse.redirect(
            `${appUrl}/?tab=owner&section=connect&discord_error=${encodeURIComponent(
              'DISCORD_BOT_TOKEN or DISCORD_APPLICATION_ID is not configured on the server.'
            )}`
          )
        );
      }
      const check = await inspectDiscordGuildPermissions(guildId, token, appId, discordApiBase);
      if (!check.botPresent) {
        return clearStateCookie(
          NextResponse.redirect(
            `${appUrl}/?tab=owner&section=connect&discord_error=${encodeURIComponent(
              `Bot is not installed in Discord server (${guildId}). Please complete the bot authorization prompt and try again.`
            )}`
          )
        );
      }
      const pendingName = check.serverName || `Discord Server (${guildId})`;
      dbOperations.setBotConversationState({
        platform: 'discord',
        externalUserId: existingUser.id,
        chatId: 'dc_picker',
        flow: 'dc_connect_guild_pending',
        step: 'confirm_target',
        payload: {
          guildId,
          serverName: pendingName,
          channelId: check.firstChannel?.id || 'default',
          channelName: check.firstChannel?.name,
          grantedPermissions: check.grantedPermissions,
          missingPermissions: check.missingPermissions
        },
        ttlMinutes: 30
      });
      const persistPendingRes = await persistDatabaseNow(env, { scope: 'auth' });
      if (!persistPendingRes.ok) {
        return clearStateCookie(
          NextResponse.redirect(
            `${appUrl}/?tab=owner&section=connect&discord_error=${encodeURIComponent(
              persistPendingRes.error || 'Failed to persist pending Discord server selection.'
            )}`
          )
        );
      }
      return clearStateCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=owner&section=connect&discord_pending_guild=${encodeURIComponent(guildId)}&discord_pending_name=${encodeURIComponent(pendingName)}`
        )
      );
    }

    if (!matchedCommunity) {
      return clearStateCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=owner&discord_error=${encodeURIComponent('Invalid target community in Discord OAuth state.')}`
        )
      );
    }

    const role = getUserRoleInCommunity(existingUser.id, matchedCommunity.id);
    if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
      return clearStateCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=owner&discord_error=${encodeURIComponent('Unauthorized: only community owners/admins can connect Discord servers.')}`
        )
      );
    }

    const entitlementCheck = verifyCommunityEntitlement(matchedCommunity.id, 'discord_server_connect', guildId);
    if (!entitlementCheck.allowed) {
      return clearStateCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=owner&discord_error=${encodeURIComponent(
            entitlementCheck.reason || 'Upgrade to Community Pro to connect additional Discord servers.'
          )}`
        )
      );
    }

    let serverName = `Discord Server (${guildId})`;
    let firstChannelId = 'default';
    let firstChannelName: string | undefined;
    let botPresence = false;
    let grantedPermissions = [
      'View Channels',
      'Send Messages',
      'Embed Links',
      'Read Message History',
      'Use Application Commands'
    ];
    let missingPermissions: string[] = [];
    const token = (env.DISCORD_BOT_TOKEN || '').trim();
    const appId = (env.DISCORD_APPLICATION_ID || '').trim();

    if (!token || !appId) {
      return clearStateCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=owner&communityId=${encodeURIComponent(matchedCommunity.id)}&discord_error=${encodeURIComponent(
            'DISCORD_BOT_TOKEN or DISCORD_APPLICATION_ID is not configured on the server. Cannot verify bot installation.'
          )}`
        )
      );
    }

    const check = await inspectDiscordGuildPermissions(guildId, token, appId, discordApiBase);
    if (check.serverName) serverName = check.serverName;
    botPresence = check.botPresent;
    if (!botPresence) {
      return clearStateCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=owner&communityId=${encodeURIComponent(matchedCommunity.id)}&discord_error=${encodeURIComponent(
            `Bot is not installed in Discord server "${serverName}". Please complete the bot authorization prompt and try again.`
          )}`
        )
      );
    }
    if (check.firstChannel?.id) {
      firstChannelId = check.firstChannel.id;
      firstChannelName = check.firstChannel.name;
    }
    grantedPermissions = check.grantedPermissions;
    missingPermissions = check.missingPermissions;

    const connectRes = dbOperations.connectDiscordGuild(
      matchedCommunity.id,
      guildId,
      serverName,
      firstChannelId,
      grantedPermissions,
      existingUser.id
    );
    if (!connectRes.success) {
      return clearStateCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=owner&communityId=${encodeURIComponent(matchedCommunity.id)}&discord_error=${encodeURIComponent(
            connectRes.message || 'Unable to link Discord server'
          )}`
        )
      );
    }

    matchedCommunity.discordConfig.botPresence = botPresence;
    matchedCommunity.discordConfig.missingPermissions = missingPermissions;
    matchedCommunity.discordConfig.status = !botPresence
      ? 'bot_not_installed'
      : missingPermissions.length === 0
        ? 'connected_and_verified'
        : 'connected_with_restricted_permissions';
    matchedCommunity.discordConfig.channelName = firstChannelName;
    matchedCommunity.discordConfig.readiness = {
      credentialsValid: Boolean(env.DISCORD_BOT_TOKEN && env.DISCORD_PUBLIC_KEY),
      botInGroup: botPresence,
      permissionsValid: botPresence && missingPermissions.length === 0,
      webhookActive: Boolean(env.DISCORD_PUBLIC_KEY),
      mappingValid: Boolean(guildId && firstChannelId && firstChannelId !== 'default'),
      e2eTested: false
    };
    const persistRes = await persistDatabaseNow(env, { scope: 'auth' });
    if (!persistRes.ok) {
      return clearStateCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=owner&communityId=${encodeURIComponent(matchedCommunity.id)}&discord_error=${encodeURIComponent(
            persistRes.error || 'Failed to persist Discord guild link to production database.'
          )}`
        )
      );
    }

    const redirectUrl = `${appUrl}/?tab=owner&communityId=${encodeURIComponent(matchedCommunity.id)}&connected_platform=discord&guild_id=${encodeURIComponent(guildId)}&guild_name=${encodeURIComponent(serverName)}&status=success`;
    return clearStateCookie(NextResponse.redirect(redirectUrl));
  }

  return clearStateCookie(NextResponse.redirect(`${appUrl}/?tab=owner&discord_status=authorized`));
}
