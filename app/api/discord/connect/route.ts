// Community OS — Real Discord Server Connection, Permission Bitfield & Channel Verification Handler
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity, isHttpsRequest } from '@/lib/services/auth';
import {
  DISCORD_OAUTH_COOKIE_NAME,
  generatePkcePair,
  getDiscordRedirectUri,
  getVerifiedAppUrl,
  signCookiePayload,
  verifyCsrfProtection
} from '@/lib/services/securityConfig';
import { verifyCommunityEntitlement } from '@/lib/services/subscriptionService';
import { safeParseJsonBody, sanitizeReturnTo } from '@/lib/services/validation';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { DISCORD_BOT_PERMISSIONS_INT, inspectDiscordGuildPermissions } from '@/lib/services/botDomainService';
import { DISCORD_DISCOVERY_COOKIE_NAME, verifyCookiePayload } from '@/lib/services/securityConfig';
import { createOwnedCommunityForExternalLink } from '@/lib/services/telegramChatPicker';

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const url = new URL(req.url);
    const mode = url.searchParams.get('mode') || 'bot';
    const intent: 'owner' | 'member' = url.searchParams.get('intent') === 'owner' ? 'owner' : 'member';
    const isUserMode = mode === 'user' || mode === 'user_oauth';
    const communityId = url.searchParams.get('communityId') || '';
    const preselectedGuildId = (url.searchParams.get('guildId') || '').trim();
    const rawReturnTo = url.searchParams.get('returnTo');
    const returnTo = rawReturnTo ? sanitizeReturnTo(rawReturnTo, '') : '';

    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req, env);

    const createNew = url.searchParams.get('createNew') === '1' || url.searchParams.get('createNew') === 'true';

    if (!isUserMode) {
      if (!authUser) {
        return NextResponse.json(
          { success: false, error: 'Authentication required to initiate Discord bot installation' },
          { status: 401 }
        );
      }
      if (!communityId && !createNew) {
        return NextResponse.json(
          { success: false, error: 'communityId or createNew=1 query parameter is required for bot installation' },
          { status: 400 }
        );
      }
      if (communityId) {
        const role = getUserRoleInCommunity(authUser.id, communityId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners can initiate Discord bot installation' },
            { status: 403 }
          );
        }
      }
    }

    const appId = (env.DISCORD_APPLICATION_ID || '').trim();
    if (!appId) {
      return NextResponse.json(
        { success: false, error: 'DISCORD_APPLICATION_ID is not configured in server runtime environment.' },
        { status: 503 }
      );
    }
    const permissions = DISCORD_BOT_PERMISSIONS_INT;
    const nonce = crypto.randomBytes(16).toString('hex');
    const userSessionSuffix = authUser ? authUser.id : 'anon';
    const targetCommState = communityId || 'userauth';
    const state = `os_discord_${mode}_${intent}_${targetCommState}_${userSessionSuffix}_${nonce}`;

    const verifiedRedirectUri = getDiscordRedirectUri(env);
    const encodedRedirectUri = encodeURIComponent(verifiedRedirectUri);
    const oauthBase = (env.DISCORD_OAUTH_BASE_URL || 'https://discord.com').trim().replace(/\/$/, '');
    const pkce = isUserMode ? generatePkcePair() : null;
    const guildPrefill = !isUserMode && /^\d{15,22}$/.test(preselectedGuildId)
      ? `&guild_id=${encodeURIComponent(preselectedGuildId)}`
      : '';

    const installUrl = isUserMode
      ? `${oauthBase}/api/oauth2/authorize?client_id=${encodeURIComponent(appId)}&response_type=code&scope=identify%20guilds%20email&state=${encodeURIComponent(state)}&redirect_uri=${encodedRedirectUri}&code_challenge=${encodeURIComponent(pkce!.codeChallenge)}&code_challenge_method=S256`
      : `${oauthBase}/api/oauth2/authorize?client_id=${encodeURIComponent(appId)}&permissions=${permissions}&scope=bot%20applications.commands&state=${encodeURIComponent(state)}&response_type=code&redirect_uri=${encodedRedirectUri}${guildPrefill}`;

    const shouldRedirect = url.searchParams.get('redirect') === 'true' || req.headers.get('accept')?.includes('text/html');
    const response = shouldRedirect
      ? NextResponse.redirect(installUrl)
      : NextResponse.json({
          success: true,
          appId,
          installUrl,
          mode,
          redirectUri: verifiedRedirectUri,
          appUrl: getVerifiedAppUrl(env),
          permissionsInteger: permissions,
          requiredScopes: isUserMode ? ['identify', 'guilds', 'email'] : ['bot', 'applications.commands'],
          requiredPermissions: [
            'View Channels (VIEW_CHANNEL)',
            'Send Messages & Threads (CREATE_PUBLIC_THREADS, SEND_MESSAGES_IN_THREADS)',
            'Manage Roles for Skill & Role Sync (MANAGE_ROLES)',
            'Embed Links & Previews',
            'Attach Files & Evidence',
            'Read Message History',
            'Use Application Slash Commands',
            'Add Reactions',
            'Manage Messages'
          ]
        });

    response.cookies.set({
      name: DISCORD_OAUTH_COOKIE_NAME,
      value: signCookiePayload(
        {
          state,
          mode,
          intent,
          codeVerifier: pkce?.codeVerifier,
          communityId: communityId || undefined,
          createNew: createNew || undefined,
          guildId: /^\d{15,22}$/.test(preselectedGuildId) ? preselectedGuildId : undefined,
          returnTo: returnTo || undefined,
          createdAt: Date.now()
        },
        env
      ),
      httpOnly: true,
      secure: isHttpsRequest(req),
      sameSite: 'lax',
      path: '/',
      maxAge: 600
    });

    return response;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }
    const parsedBody = await safeParseJsonBody<{
      communityId?: string;
      createNew?: boolean;
      newCommunityName?: string;
      serverId?: string;
      serverName?: string;
      channelId?: string;
      channelName?: string;
      requestsChannelId?: string;
      requestsChannelName?: string;
      tasksChannelId?: string;
      tasksChannelName?: string;
      announcementsChannelId?: string;
      announcementsChannelName?: string;
      forumRequestsChannelId?: string;
      forumTasksChannelId?: string;
      autoThreadsForRequests?: boolean;
      autoThreadsForTasks?: boolean;
      autoRoleSync?: boolean;
    }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const {
      communityId: rawCommunityId,
      createNew,
      newCommunityName,
      serverId,
      serverName,
      channelId,
      channelName,
      requestsChannelId,
      requestsChannelName,
      tasksChannelId,
      tasksChannelName,
      announcementsChannelId,
      announcementsChannelName,
      forumRequestsChannelId,
      forumTasksChannelId,
      autoThreadsForRequests,
      autoThreadsForTasks,
      autoRoleSync
    } = parsedBody.data;

    if (!rawCommunityId && !createNew) {
      return NextResponse.json({ success: false, error: 'communityId or createNew is required' }, { status: 400 });
    }

    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    if (rawCommunityId) {
      const role = getUserRoleInCommunity(authUser.id, rawCommunityId);
      if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
        return NextResponse.json({ success: false, error: 'Unauthorized: only community owners can link Discord servers' }, { status: 403 });
      }
    }

    if (!serverId || !serverId.trim()) {
      return NextResponse.json({ success: false, error: 'Valid Discord Server ID (Guild ID) is required' }, { status: 400 });
    }

    const cleanServerId = serverId.trim();
    const dbPre = getDatabase();

    // Verify user actually holds owner/MANAGE_GUILD/ADMINISTRATOR rights for this guild (fail-closed unless already linked to user's own community or platform_admin)
    const cookieRaw = req.cookies.get(DISCORD_DISCOVERY_COOKIE_NAME)?.value;
    const discCookie = verifyCookiePayload<{
      userId?: string;
      manageableGuilds?: Array<{ id?: string }>;
      createdAt?: number;
    }>(cookieRaw, env);
    const hasCookieManage = Boolean(
      discCookie &&
        (!discCookie.userId || discCookie.userId === authUser.id) &&
        (!discCookie.createdAt || Date.now() - discCookie.createdAt < 30 * 60 * 1000) &&
        Array.isArray(discCookie.manageableGuilds) &&
        discCookie.manageableGuilds.some((g) => String(g?.id || '').trim() === cleanServerId)
    );
    const savedGuildState = (dbPre.botConversationStates || []).find(
      (s) => s.platform === 'discord' && s.externalUserId === authUser.id && s.chatId === '__manageable_guilds__'
    );
    const hasSavedManage = Boolean(
      Array.isArray(savedGuildState?.payload?.guilds) &&
        (savedGuildState!.payload!.guilds as Array<{ id?: string }>).some((g) => String(g?.id || '').trim() === cleanServerId)
    );
    const isAlreadyOwnedLink = Boolean(
      rawCommunityId &&
        dbPre.communities.some(
          (c) =>
            c.id === rawCommunityId &&
            (c.discordConfig?.serverId === cleanServerId ||
              (c.connectedDiscordServers || []).some((s) => s.serverId === cleanServerId))
        )
    );

    if (!hasCookieManage && !hasSavedManage && !isAlreadyOwnedLink && authUser.platformRole !== 'platform_admin') {
      return NextResponse.json(
        {
          success: false,
          code: 'guild_not_manageable',
          error:
            'You do not have verified management permissions (Owner / Manage Server / Administrator) for this Discord server. Click "Connect Discord Server" to authorize with OAuth2 first.'
        },
        { status: 403 }
      );
    }

    if (rawCommunityId) {
      const entitlementCheck = verifyCommunityEntitlement(rawCommunityId, 'discord_server_connect', cleanServerId);
      if (!entitlementCheck.allowed) {
        return NextResponse.json({
          success: false,
          error: entitlementCheck.reason,
          upgradeUrl: entitlementCheck.upgradeUrl
        }, { status: 403 });
      }
    }

    const token = (env.DISCORD_BOT_TOKEN || '').trim();
    const appId = (env.DISCORD_APPLICATION_ID || '').trim();
    const discordApiBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').trim().replace(/\/$/, '');
    if (!token || !appId) {
      return NextResponse.json(
        {
          success: false,
          error: 'DISCORD_BOT_TOKEN or DISCORD_APPLICATION_ID is not configured; cannot verify live Discord server membership.'
        },
        { status: 503 }
      );
    }

    const check = await inspectDiscordGuildPermissions(cleanServerId, token, appId, discordApiBase);
    if (!check.botPresent) {
      return NextResponse.json(
        {
          success: false,
          code: 'bot_not_installed',
          error: `Discord Bot is not authorized in server "${cleanServerId}" (${check.error || 'Not a guild member'}). Complete "Install Bot" OAuth first.`
        },
        { status: 400 }
      );
    }

    const actualServerName = serverName?.trim() || check.serverName || `Discord Guild (${cleanServerId})`;
    const resolvedChannelId = (channelId && channelId !== 'default' ? channelId.trim() : check.firstChannel?.id) || '';
    const resolvedChannelName = channelName?.trim() || check.firstChannel?.name;

    let communityId = rawCommunityId || '';
    if (!communityId && createNew) {
      const created = createOwnedCommunityForExternalLink(
        authUser.id,
        newCommunityName?.trim() || actualServerName,
        `${actualServerName} — connected via Discord.`
      );
      if (!created.ok) {
        return NextResponse.json(
          { success: false, error: created.error, upgradeUrl: created.upgradeUrl },
          { status: created.status }
        );
      }
      communityId = created.community.id;
    }

    const result = dbOperations.connectDiscordGuild(
      communityId,
      cleanServerId,
      actualServerName,
      resolvedChannelId || 'default',
      check.grantedPermissions,
      authUser.id
    );
    if (!result.success) {
      return NextResponse.json(
        {
          success: false,
          conflict: Boolean((result as any).conflict),
          error: result.message || 'Unable to connect Discord server'
        },
        { status: (result as any).conflict ? 409 : 400 }
      );
    }
    dbOperations.clearBotConversationState('discord', authUser.id, 'dc_picker', env);

    const db = getDatabase();
    const comm = db.communities.find((c) => c.id === communityId);
    if (comm) {
      comm.discordConfig.botPresence = true;
      comm.discordConfig.channelName = resolvedChannelName;
      if (requestsChannelId !== undefined) comm.discordConfig.requestsChannelId = requestsChannelId || undefined;
      if (requestsChannelName !== undefined) comm.discordConfig.requestsChannelName = requestsChannelName || undefined;
      if (tasksChannelId !== undefined) comm.discordConfig.tasksChannelId = tasksChannelId || undefined;
      if (tasksChannelName !== undefined) comm.discordConfig.tasksChannelName = tasksChannelName || undefined;
      if (announcementsChannelId !== undefined) comm.discordConfig.announcementsChannelId = announcementsChannelId || undefined;
      if (announcementsChannelName !== undefined) comm.discordConfig.announcementsChannelName = announcementsChannelName || undefined;
      if (forumRequestsChannelId !== undefined) comm.discordConfig.forumRequestsChannelId = forumRequestsChannelId || undefined;
      if (forumTasksChannelId !== undefined) comm.discordConfig.forumTasksChannelId = forumTasksChannelId || undefined;
      if (autoThreadsForRequests !== undefined) comm.discordConfig.autoThreadsForRequests = Boolean(autoThreadsForRequests);
      if (autoThreadsForTasks !== undefined) comm.discordConfig.autoThreadsForTasks = Boolean(autoThreadsForTasks);
      if (autoRoleSync !== undefined) comm.discordConfig.autoRoleSync = Boolean(autoRoleSync);
      comm.discordConfig.missingPermissions = check.missingPermissions;
      comm.discordConfig.status =
        check.missingPermissions.length === 0 ? 'connected_and_verified' : 'connected_with_restricted_permissions';
      comm.discordConfig.readiness = {
        credentialsValid: Boolean(env.DISCORD_PUBLIC_KEY && env.DISCORD_BOT_TOKEN),
        botInGroup: true,
        permissionsValid: check.missingPermissions.length === 0,
        webhookActive: Boolean(env.DISCORD_PUBLIC_KEY),
        mappingValid: Boolean(cleanServerId && resolvedChannelId),
        e2eTested: comm.discordConfig.readiness?.e2eTested ?? false,
        lastE2eTestedAt: comm.discordConfig.lastE2eTestedAt
      };
    }
    const persistRes = await persistDatabaseNow(env, { scope: 'auth' });
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Failed to persist Discord server connection.' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      community: result.community,
      server: {
        id: cleanServerId,
        name: actualServerName,
        channelId: resolvedChannelId || undefined,
        channelName: resolvedChannelName,
        status: comm?.discordConfig.status || 'connected_and_verified',
        botPresent: true,
        permissions: check.grantedPermissions,
        missingPermissions: check.missingPermissions
      }
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
