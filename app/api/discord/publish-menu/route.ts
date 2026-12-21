// Community OS — Publish In-Guild Interactive Menu Embed with Buttons
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { buildDiscordHubMessage } from '@/lib/services/botDomainService';
import { getVerifiedAppUrl, verifyCsrfProtection } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { safeParseJsonBody } from '@/lib/services/validation';

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }

    const parsedBody = await safeParseJsonBody<{ communityId?: string; channelId?: string }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const { communityId, channelId } = parsedBody.data;

    if (!communityId) {
      return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
    }

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    const role = getUserRoleInCommunity(authUser.id, communityId);

    if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
      return NextResponse.json({ success: false, error: 'Unauthorized: only community owners can publish community menus' }, { status: 403 });
    }

    const db = getDatabase();
    const community = db.communities.find(c => c.id === communityId);
    if (!community) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
    }

    const targetChannelId = channelId?.trim() || community.discordConfig.channelId || '';
    if (!targetChannelId || !/^\d{17,22}$/.test(targetChannelId)) {
      return NextResponse.json(
        {
          success: false,
          error: 'No valid Discord target channel selected. Choose a connected server text channel first.'
        },
        { status: 400 }
      );
    }

    const token = (env.DISCORD_BOT_TOKEN || '').trim();
    if (!token) {
      return NextResponse.json(
        {
          success: false,
          error: 'DISCORD_BOT_TOKEN is not configured on the server. Live Discord menu publishing is unavailable.'
        },
        { status: 503 }
      );
    }

    const appUrl = getVerifiedAppUrl(env);
    const payload = buildDiscordHubMessage(community, null, appUrl);
    const dcBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').trim().replace(/\/$/, '');

    const allowedServerIds = new Set<string>();
    if (community.discordConfig?.serverId) allowedServerIds.add(String(community.discordConfig.serverId));
    for (const s of community.connectedDiscordServers || []) {
      if (s.serverId) allowedServerIds.add(String(s.serverId));
    }
    for (const cc of db.communityConnections || []) {
      if (cc.communityId === communityId && cc.platform === 'discord' && cc.externalChatId) {
        allowedServerIds.add(String(cc.externalChatId));
      }
    }
    if (allowedServerIds.size === 0) {
      return NextResponse.json(
        { success: false, error: 'No Discord server is connected to this community.' },
        { status: 400 }
      );
    }

    try {
      const chRes = await fetch(`${dcBase}/channels/${targetChannelId}`, {
        headers: { Authorization: `Bot ${token}`, 'User-Agent': 'CommunityOS/1.0' },
        signal: AbortSignal.timeout(8000)
      });
      if (!chRes.ok) {
        return NextResponse.json(
          { success: false, error: 'Unable to verify target Discord channel membership.' },
          { status: 400 }
        );
      }
      const chJson = (await chRes.json()) as { guild_id?: string };
      if (!chJson?.guild_id || !allowedServerIds.has(String(chJson.guild_id))) {
        return NextResponse.json(
          { success: false, error: 'Forbidden: selected channel does not belong to a Discord server connected to this community.' },
          { status: 403 }
        );
      }
    } catch {
      return NextResponse.json(
        { success: false, error: 'Failed to verify target Discord channel with Discord API.' },
        { status: 502 }
      );
    }

    let messageId = '';
    try {
      const discordRes = await fetch(`${dcBase}/channels/${targetChannelId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bot ${token}`,
          'Content-Type': 'application/json',
          'User-Agent': 'CommunityOS/1.0'
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000)
      });

      if (!discordRes.ok) {
        const errData = ((await discordRes.json().catch(() => ({}))) || {}) as any;
        return NextResponse.json(
          {
            success: false,
            error: `Discord API Error (HTTP ${discordRes.status}): ${errData.message || 'Check bot permissions in channel'}`
          },
          { status: 400 }
        );
      }
      const sentMsg = (await discordRes.json()) as any;
      if (!sentMsg?.id) {
        return NextResponse.json(
          { success: false, error: 'Discord API did not return a published message ID.' },
          { status: 502 }
        );
      }
      messageId = String(sentMsg.id);
    } catch (netErr: any) {
      return NextResponse.json(
        {
          success: false,
          error: `Network error publishing to Discord: ${netErr.message}`
        },
        { status: 502 }
      );
    }

    dbOperations.saveMenuMessage(communityId, 'discord', messageId, targetChannelId);
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json({ success: false, error: 'Database persistence failed' }, { status: 503 });
    }

    return NextResponse.json({
      success: true,
      messageId,
      channelId: targetChannelId,
      deliveryStatus: 'live_published',
      publishedAt: new Date().toISOString(),
      details: `Interactive action menu published successfully to Discord channel ${targetChannelId}.`
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
