// Community OS — Discord OAuth Installation & Identity Callback Route
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow, saveDatabase } from '@/lib/db/store';
import { createSession, getAuthenticatedUserFromRequest, getUserRoleInCommunity, setSessionCookie } from '@/lib/services/auth';
import { DISCORD_OAUTH_COOKIE_NAME, getDiscordRedirectUri, getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { sanitizeReturnTo } from '@/lib/services/validation';
import { verifyCommunityEntitlement } from '@/lib/services/subscriptionService';
import { User } from '@/lib/types';
import { getRuntimeEnv } from '@/lib/env';

export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const guildId = url.searchParams.get('guild_id');
  const state = url.searchParams.get('state');
  const error = url.searchParams.get('error');
  const errorDescription = url.searchParams.get('error_description');

  const appUrl = getVerifiedAppUrl(env);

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
    communityId?: string;
    returnTo?: string;
    createdAt?: number;
  } | null = null;
  if (rawCookie) {
    try {
      storedStateObj = JSON.parse(rawCookie);
    } catch {
      return NextResponse.redirect(
        `${appUrl}/?discord_error=${encodeURIComponent('Corrupted Discord OAuth state cookie')}`
      );
    }
    if (!storedStateObj || storedStateObj.state !== state) {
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

  const isUserAuthMode = state.startsWith('os_discord_user_');
  const intent: 'owner' | 'member' = state.includes('_owner_') ? 'owner' : 'member';
  await ensureDatabaseHydrated(env);
  const existingUser = await getAuthenticatedUserFromRequest(req);
  const db = getDatabase();

  const clearStateCookie = (res: NextResponse) => {
    res.cookies.set({ name: DISCORD_OAUTH_COOKIE_NAME, value: '', path: '/', maxAge: 0 });
    return res;
  };

  // User Identity OAuth Mode
  if (isUserAuthMode && code) {
    const clientId = env.DISCORD_APPLICATION_ID || '1565501338597462099';
    const clientSecret = env.DISCORD_CLIENT_SECRET;
    const redirectUri = getDiscordRedirectUri(env);
    const isDevMock = env.NODE_ENV !== 'production' && code.startsWith('mock_');

    let discordUser: { id: string; username: string; email?: string; verified?: boolean; avatar?: string } | null = null;
    let oauthExchangeError: string | null = null;

    if (clientSecret && !isDevMock) {
      try {
        const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret.trim(),
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri
          }).toString()
        });

        if (tokenRes.ok) {
          const tokenData = (await tokenRes.json()) as any;
          const userRes = await fetch('https://discord.com/api/users/@me', {
            headers: { Authorization: `Bearer ${tokenData.access_token}` }
          });
          if (userRes.ok) {
            discordUser = (await userRes.json()) as any;
          } else {
            oauthExchangeError = `Discord profile lookup failed (HTTP ${userRes.status})`;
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
        email: `discord_${code.slice(0, 8)}@discord.user`,
        verified: true
      };
    }

    if (!discordUser) {
      return clearStateCookie(
        NextResponse.redirect(`${appUrl}/?discord_error=${encodeURIComponent('Unable to retrieve Discord user profile')}`)
      );
    }

    if (existingUser) {
      const linkRes = dbOperations.linkPlatformIdentity(
        existingUser.id,
        'discord',
        discordUser.id,
        discordUser.username
      );
      if (linkRes && 'error' in linkRes) {
        return clearStateCookie(
          NextResponse.redirect(`${appUrl}/?discord_error=${encodeURIComponent(linkRes.error)}`)
        );
      }
      await persistDatabaseNow(env);
      const safeReturnTo = storedStateObj?.returnTo ? sanitizeReturnTo(storedStateObj.returnTo, '') : '';
      const targetQuery =
        intent === 'owner'
          ? 'account_updated=discord_linked&tab=owner&section=connect'
          : 'account_updated=discord_linked&tab=member&subtab=identity';
      return clearStateCookie(
        NextResponse.redirect(safeReturnTo ? `${appUrl}${safeReturnTo}` : `${appUrl}/?${targetQuery}`)
      );
    }

    let user = db.users.find((u) => u.identities?.discordId === discordUser!.id);
    if (!user && discordUser.email && discordUser.verified === true) {
      user = db.users.find((u) => u.email.toLowerCase() === discordUser!.email!.toLowerCase());
    }

    if (!user) {
      const newUserId = `usr_${Date.now()}`;
      const now = new Date().toISOString();
      const newUser: User = {
        id: newUserId,
        name: discordUser.username,
        email: discordUser.email || `${discordUser.username.toLowerCase()}@discord.user`,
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
          displayName: discordUser.username,
          biography: 'Verified Discord collaborator.',
          skills: [{ id: 'sk_discord', name: 'Discord Operations', level: 'intermediate', verified: true, endorsementsCount: 1 }],
          interests: ['Web3', 'Community Operations'],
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
      saveDatabase(db);
      user = newUser;
    } else {
      if (!user.identities) user.identities = {};
      user.identities.discordId = discordUser.id;
      user.identities.discordUsername = discordUser.username;
      user.identities.linkedAt = new Date().toISOString();
      saveDatabase(db);
    }

    const session = createSession(user.id, req.headers.get('user-agent') || undefined);
    await persistDatabaseNow(env);
    const ownsAnyCommunity = (db.communities || []).some((c) => c.ownerId === user!.id);
    const targetTab = intent === 'owner' && ownsAnyCommunity ? 'owner' : 'member';
    const onboardingParam = intent === 'owner' && !ownsAnyCommunity ? '&onboarding=owner' : '';
    const safeReturnTo = storedStateObj?.returnTo ? sanitizeReturnTo(storedStateObj.returnTo, '') : '';
    const destination = safeReturnTo
      ? `${appUrl}${safeReturnTo}`
      : `${appUrl}/?tab=${targetTab}&connected_platform=discord&login_success=true${onboardingParam}`;

    const res = NextResponse.redirect(destination);
    setSessionCookie(res, session.token, { isCrossSite: false, req });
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

    const matchedCommunity = db.communities.find(
      (c) => (storedStateObj?.communityId && c.id === storedStateObj.communityId) || state.includes(`_${c.id}_`)
    );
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
    const token = (env.DISCORD_BOT_TOKEN || '').trim();

    if (token) {
      try {
        const headers = {
          Authorization: `Bot ${token}`,
          'User-Agent': 'CommunityOS/1.0 (https://community-outcome.ghazghazibahaeddin.workers.dev)'
        };
        const [guildRes, channelsRes] = await Promise.all([
          fetch(`https://discord.com/api/v10/guilds/${guildId}`, { headers }),
          fetch(`https://discord.com/api/v10/guilds/${guildId}/channels`, { headers }).catch(() => null)
        ]);
        if (guildRes.ok) {
          const guildData = (await guildRes.json()) as any;
          serverName = guildData.name || serverName;
          botPresence = true;
        }
        if (channelsRes?.ok) {
          const chList = (await channelsRes.json()) as any[];
          const textCh = (Array.isArray(chList) ? chList : [])
            .filter((ch) => ch && (ch.type === 0 || ch.type === 5))
            .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))[0];
          if (textCh?.id) {
            firstChannelId = String(textCh.id);
            firstChannelName = String(textCh.name || 'general');
          }
        }
      } catch (fetchErr) {
        console.error('Failed to query guild/channels from Discord API:', fetchErr);
      }
    }

    const defaultPermissions = [
      'View Channels',
      'Send Messages',
      'Embed Links',
      'Read Message History',
      'Use Application Commands'
    ];

    dbOperations.connectDiscordGuild(matchedCommunity.id, guildId, serverName, firstChannelId, defaultPermissions);
    matchedCommunity.discordConfig.botPresence = botPresence;
    matchedCommunity.discordConfig.channelName = firstChannelName;
    matchedCommunity.discordConfig.readiness = {
      credentialsValid: Boolean(env.DISCORD_BOT_TOKEN && env.DISCORD_PUBLIC_KEY),
      botInGroup: botPresence,
      permissionsValid: botPresence,
      webhookActive: Boolean(env.DISCORD_PUBLIC_KEY),
      mappingValid: Boolean(guildId && firstChannelId && firstChannelId !== 'default'),
      e2eTested: false
    };
    await persistDatabaseNow(env);

    const redirectUrl = `${appUrl}/?tab=owner&connected_platform=discord&guild_id=${encodeURIComponent(guildId)}&guild_name=${encodeURIComponent(serverName)}&status=success`;
    return clearStateCookie(NextResponse.redirect(redirectUrl));
  }

  return clearStateCookie(NextResponse.redirect(`${appUrl}/?tab=owner&discord_status=authorized`));
}
