// Community OS — Discord Guild Text Channels Discovery Endpoint for Owner Channel Selection
import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { resolveRuntimeEnvAsync } from '@/lib/env';

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const url = new URL(req.url);
    const communityId = url.searchParams.get('communityId') || '';
    const explicitServerId = url.searchParams.get('serverId') || '';
    if (!communityId) {
      return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
    }

    const role = getUserRoleInCommunity(authUser.id, communityId);
    if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
      return NextResponse.json({ success: false, error: 'Owner or admin role required' }, { status: 403 });
    }

    const db = getDatabase();
    const community = db.communities.find((c) => c.id === communityId);
    if (!community) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
    }

    const serverId = explicitServerId.trim() || community.discordConfig?.serverId || '';
    if (!serverId) {
      return NextResponse.json(
        { success: false, error: 'No Discord server ID linked to this community yet.' },
        { status: 400 }
      );
    }

    if (explicitServerId.trim()) {
      const belongsToCommunity =
        community.discordConfig?.serverId === serverId ||
        (community.connectedDiscordServers || []).some((s) => s.serverId === serverId) ||
        (db.communityConnections || []).some(
          (cc) => cc.communityId === communityId && cc.platform === 'discord' && cc.externalChatId === serverId
        );
      if (!belongsToCommunity && authUser.platformRole !== 'platform_admin') {
        const linkedElsewhere = db.communities.some(
          (c) =>
            c.id !== communityId &&
            (c.discordConfig?.serverId === serverId ||
              (c.connectedDiscordServers || []).some((s) => s.serverId === serverId))
        );
        const savedGuildState = (db.botConversationStates || []).find(
          (s) => s.platform === 'discord' && s.externalUserId === authUser.id && s.chatId === '__manageable_guilds__'
        );
        const managesGuild =
          Array.isArray(savedGuildState?.payload?.guilds) &&
          (savedGuildState!.payload!.guilds as Array<{ id?: string }>).some((g) => String(g?.id) === serverId);
        if (linkedElsewhere || !managesGuild) {
          return NextResponse.json(
            { success: false, error: 'Forbidden: you do not have access to inspect channels for this Discord server.' },
            { status: 403 }
          );
        }
      }
    }

    const token = (env.DISCORD_BOT_TOKEN || '').trim();
    if (!token) {
      return NextResponse.json(
        { success: false, error: 'DISCORD_BOT_TOKEN is not configured in server runtime environment.' },
        { status: 503 }
      );
    }

    const dcBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').trim().replace(/\/$/, '');
    const res = await fetch(`${dcBase}/guilds/${encodeURIComponent(serverId)}/channels`, {
      headers: {
        Authorization: `Bot ${token}`,
        'User-Agent': 'CommunityOS/1.0'
      },
      signal: AbortSignal.timeout(8000)
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return NextResponse.json(
        {
          success: false,
          error: (errData as any)?.message || `Discord API returned HTTP ${res.status} fetching channels`
        },
        { status: res.status === 404 || res.status === 403 ? 400 : 502 }
      );
    }

    const allChannels = (await res.json()) as any[];
    const textChannels = (Array.isArray(allChannels) ? allChannels : [])
      .filter((ch) => ch && (ch.type === 0 || ch.type === 5 || ch.type === 15))
      .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))
      .map((ch) => ({
        id: String(ch.id),
        name: String(ch.name || 'channel'),
        type: Number(ch.type)
      }));

    return NextResponse.json({
      success: true,
      serverId,
      channels: textChannels
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
