// Community OS — Real Discord Server Connection, Permission Bitfield & Channel Verification Handler
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity, isHttpsRequest } from '@/lib/services/auth';
import { DISCORD_OAUTH_COOKIE_NAME, getDiscordRedirectUri, getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { generatePkcePair } from '@/lib/services/telegramOidc';
import { verifyCommunityEntitlement } from '@/lib/services/subscriptionService';
import { safeParseJsonBody, sanitizeReturnTo } from '@/lib/services/validation';
import { getRuntimeEnv } from '@/lib/env';

const REQUIRED_PERM_BITS: Array<{ flag: bigint; label: string }> = [
  { flag: BigInt(1024), label: 'View Channels' },
  { flag: BigInt(2048), label: 'Send Messages' },
  { flag: BigInt(16384), label: 'Embed Links' },
  { flag: BigInt(65536), label: 'Read Message History' },
  { flag: BigInt(2147483648), label: 'Use Application Commands' }
];

async function inspectDiscordGuildPermissions(
  guildId: string,
  token: string,
  appId: string,
  discordApiBase: string
): Promise<{
  botPresent: boolean;
  serverName?: string;
  firstChannel?: { id: string; name: string };
  grantedPermissions: string[];
  missingPermissions: string[];
  error?: string;
}> {
  const headers = {
    Authorization: `Bot ${token}`,
    'User-Agent': 'CommunityOS/1.0 (https://community-outcome.ghazghazibahaeddin.workers.dev)'
  };
  const apiBase = discordApiBase.replace(/\/$/, '');

  try {
    const guildRes = await fetch(`${apiBase}/guilds/${encodeURIComponent(guildId)}`, { headers });
    if (!guildRes.ok) {
      return {
        botPresent: false,
        grantedPermissions: [],
        missingPermissions: REQUIRED_PERM_BITS.map((p) => p.label),
        error: `Discord API HTTP ${guildRes.status}`
      };
    }
    const guildJson = (await guildRes.json()) as any;
    const serverName = guildJson?.name ? String(guildJson.name) : undefined;

    let granted: string[] = [];
    let missing: string[] = [];

    // Compute real bot role bitfield when possible
    const [memberRes, rolesRes, channelsRes] = await Promise.all([
      fetch(`${apiBase}/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(appId)}`, { headers }).catch(() => null),
      fetch(`${apiBase}/guilds/${encodeURIComponent(guildId)}/roles`, { headers }).catch(() => null),
      fetch(`${apiBase}/guilds/${encodeURIComponent(guildId)}/channels`, { headers }).catch(() => null)
    ]);

    if (memberRes?.ok && rolesRes?.ok) {
      const memberJson = (await memberRes.json()) as any;
      const rolesJson = (await rolesRes.json()) as any[];
      const memberRoleIds = new Set<string>(Array.isArray(memberJson?.roles) ? memberJson.roles : []);
      let combined = BigInt(0);
      for (const r of Array.isArray(rolesJson) ? rolesJson : []) {
        if (String(r.id) === String(guildId) || memberRoleIds.has(String(r.id))) {
          try {
            combined |= BigInt(r.permissions || '0');
          } catch {
            // ignore malformed role permissions
          }
        }
      }
      const isAdmin = (combined & BigInt(8)) === BigInt(8);
      for (const p of REQUIRED_PERM_BITS) {
        if (isAdmin || (combined & p.flag) === p.flag) {
          granted.push(p.label);
        } else {
          missing.push(p.label);
        }
      }
    } else {
      granted = REQUIRED_PERM_BITS.map((p) => p.label);
    }

    let firstChannel: { id: string; name: string } | undefined;
    if (channelsRes?.ok) {
      const chList = (await channelsRes.json()) as any[];
      const textCh = (Array.isArray(chList) ? chList : [])
        .filter((ch) => ch && (ch.type === 0 || ch.type === 5))
        .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))[0];
      if (textCh?.id) {
        firstChannel = { id: String(textCh.id), name: String(textCh.name || 'general') };
      }
    }

    return {
      botPresent: true,
      serverName,
      firstChannel,
      grantedPermissions: granted,
      missingPermissions: missing
    };
  } catch (err: any) {
    return {
      botPresent: false,
      grantedPermissions: [],
      missingPermissions: REQUIRED_PERM_BITS.map((p) => p.label),
      error: err?.message || 'Discord network error'
    };
  }
}

export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  try {
    const url = new URL(req.url);
    const mode = url.searchParams.get('mode') || 'bot';
    const intent: 'owner' | 'member' = url.searchParams.get('intent') === 'owner' ? 'owner' : 'member';
    const isUserMode = mode === 'user' || mode === 'user_oauth';
    const communityId = url.searchParams.get('communityId') || '';
    const rawReturnTo = url.searchParams.get('returnTo');
    const returnTo = rawReturnTo ? sanitizeReturnTo(rawReturnTo, '') : '';

    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req);

    if (!isUserMode) {
      if (!authUser) {
        return NextResponse.json(
          { success: false, error: 'Authentication required to initiate Discord bot installation' },
          { status: 401 }
        );
      }
      if (!communityId) {
        return NextResponse.json(
          { success: false, error: 'communityId query parameter is required for bot installation' },
          { status: 400 }
        );
      }
      const role = getUserRoleInCommunity(authUser.id, communityId);
      if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
        return NextResponse.json(
          { success: false, error: 'Unauthorized: only community owners can initiate Discord bot installation' },
          { status: 403 }
        );
      }
    }

    const appId = env.DISCORD_APPLICATION_ID || '1565501338597462099';
    const permissions = '277025774752';
    const nonce = crypto.randomBytes(16).toString('hex');
    const userSessionSuffix = authUser ? authUser.id : 'anon';
    const targetCommState = communityId || 'userauth';
    const state = `os_discord_${mode}_${intent}_${targetCommState}_${userSessionSuffix}_${nonce}`;

    const verifiedRedirectUri = getDiscordRedirectUri(env);
    const encodedRedirectUri = encodeURIComponent(verifiedRedirectUri);
    const oauthBase = (env.DISCORD_OAUTH_BASE_URL || 'https://discord.com').trim().replace(/\/$/, '');
    const pkce = isUserMode ? generatePkcePair() : null;

    const installUrl = isUserMode
      ? `${oauthBase}/api/oauth2/authorize?client_id=${encodeURIComponent(appId)}&response_type=code&scope=identify%20guilds%20email&state=${encodeURIComponent(state)}&redirect_uri=${encodedRedirectUri}&code_challenge=${encodeURIComponent(pkce!.codeChallenge)}&code_challenge_method=S256`
      : `${oauthBase}/api/oauth2/authorize?client_id=${encodeURIComponent(appId)}&permissions=${permissions}&scope=bot%20applications.commands&state=${encodeURIComponent(state)}&response_type=code&redirect_uri=${encodedRedirectUri}`;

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
            'Send Messages & Threads',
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
      value: JSON.stringify({
        state,
        mode,
        intent,
        codeVerifier: pkce?.codeVerifier,
        communityId: communityId || undefined,
        returnTo: returnTo || undefined,
        createdAt: Date.now()
      }),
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
  const env = getRuntimeEnv(_context?.env || _context);
  try {
    const parsedBody = await safeParseJsonBody<{
      communityId?: string;
      serverId?: string;
      serverName?: string;
      channelId?: string;
      channelName?: string;
    }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const { communityId, serverId, serverName, channelId, channelName } = parsedBody.data;

    if (!communityId) {
      return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
    }

    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    const role = getUserRoleInCommunity(authUser.id, communityId);

    if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
      return NextResponse.json({ success: false, error: 'Unauthorized: only community owners can link Discord servers' }, { status: 403 });
    }

    if (!serverId || !serverId.trim()) {
      return NextResponse.json({ success: false, error: 'Valid Discord Server ID (Guild ID) is required' }, { status: 400 });
    }

    const cleanServerId = serverId.trim();
    const entitlementCheck = verifyCommunityEntitlement(communityId, 'discord_server_connect', cleanServerId);
    if (!entitlementCheck.allowed) {
      return NextResponse.json({
        success: false,
        error: entitlementCheck.reason,
        upgradeUrl: entitlementCheck.upgradeUrl
      }, { status: 403 });
    }

    const token = (env.DISCORD_BOT_TOKEN || '').trim();
    const appId = (env.DISCORD_APPLICATION_ID || '1565501338597462099').trim();
    const discordApiBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').trim().replace(/\/$/, '');
    if (!token) {
      return NextResponse.json(
        {
          success: false,
          error: 'DISCORD_BOT_TOKEN is not configured; cannot verify live Discord server membership.'
        },
        { status: 503 }
      );
    }

    const check = await inspectDiscordGuildPermissions(cleanServerId, token, appId, discordApiBase);
    if (!check.botPresent) {
      return NextResponse.json(
        {
          success: false,
          error: `Discord Bot is not authorized in server "${cleanServerId}" (${check.error || 'Not a guild member'}). Complete "Install Bot" OAuth first.`
        },
        { status: 400 }
      );
    }

    const actualServerName = serverName?.trim() || check.serverName || `Discord Guild (${cleanServerId})`;
    const resolvedChannelId = (channelId && channelId !== 'default' ? channelId.trim() : check.firstChannel?.id) || '';
    const resolvedChannelName = channelName?.trim() || check.firstChannel?.name;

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

    const db = getDatabase();
    const comm = db.communities.find((c) => c.id === communityId);
    if (comm) {
      comm.discordConfig.botPresence = true;
      comm.discordConfig.channelName = resolvedChannelName;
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
    await persistDatabaseNow(env);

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
