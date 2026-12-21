// Community OS — Discord Guild Roles Discovery & Role/Verified-Skill Sync Endpoint
import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';
import { syncDiscordMemberRoles } from '@/lib/services/botDomainService';
import { safeParseJsonBody } from '@/lib/services/validation';

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const url = new URL(req.url);
    const communityId = (url.searchParams.get('communityId') || '').trim();
    const explicitServerId = (url.searchParams.get('serverId') || '').trim();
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

    const serverId = explicitServerId || community.discordConfig?.serverId || '';
    if (!serverId) {
      return NextResponse.json(
        { success: false, error: 'No Discord server ID linked to this community yet.' },
        { status: 400 }
      );
    }

    if (explicitServerId) {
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
            { success: false, error: 'Forbidden: you do not have access to inspect roles for this Discord server.' },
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
    const res = await fetch(`${dcBase}/guilds/${encodeURIComponent(serverId)}/roles`, {
      headers: {
        Authorization: `Bot ${token}`,
        'User-Agent': 'CommunityOS/1.0'
      },
      signal: AbortSignal.timeout(8000)
    });

    if (!res.ok) {
      const errData = (await res.json().catch(() => ({}))) as any;
      return NextResponse.json(
        {
          success: false,
          error: errData?.message || `Discord API returned HTTP ${res.status} fetching roles`
        },
        { status: res.status === 404 || res.status === 403 ? 400 : 502 }
      );
    }

    const rawRoles = (await res.json()) as any[];
    const assignableRoles = (Array.isArray(rawRoles) ? rawRoles : [])
      .filter((r) => r && String(r.id) !== serverId && !r.managed)
      .sort((a, b) => Number(b.position ?? 0) - Number(a.position ?? 0))
      .map((r) => ({
        id: String(r.id),
        name: String(r.name || 'role'),
        color: Number(r.color ?? 0),
        position: Number(r.position ?? 0)
      }));

    return NextResponse.json({
      success: true,
      serverId,
      roles: assignableRoles,
      autoRoleSync: community.discordConfig?.autoRoleSync ?? false,
      roleMappings: community.discordConfig?.roleMappings || {},
      skillRoleMappings: community.discordConfig?.skillRoleMappings || {}
    });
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

    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const parsed = await safeParseJsonBody<{ communityId?: string; userId?: string }>(req);
    if (!parsed.ok) {
      return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    }

    const communityId = String(parsed.data?.communityId || '').trim();
    const targetUserId = String(parsed.data?.userId || '').trim();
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

    if (!community.discordConfig?.connected || !community.discordConfig?.serverId) {
      return NextResponse.json({ success: false, error: 'No Discord server linked to this community.' }, { status: 400 });
    }

    const targetMemberships = targetUserId
      ? db.memberships.filter((m) => m.communityId === communityId && m.userId === targetUserId)
      : db.memberships.filter((m) => m.communityId === communityId);

    const results: Array<{
      userId: string;
      name: string;
      ok: boolean;
      added: string[];
      removed: string[];
      skippedReason?: string;
      errors: string[];
    }> = [];

    for (const mem of targetMemberships) {
      const user = db.users.find((u) => u.id === mem.userId);
      if (!user || !user.identities?.discordId) continue;
      const syncRes = await syncDiscordMemberRoles({ community, user, explicitEnv: env });
      results.push({
        userId: user.id,
        name: user.name,
        ...syncRes
      });
    }

    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json({ success: false, error: 'Database persistence failed' }, { status: 503 });
    }

    const syncedCount = results.filter((r) => r.ok && !r.skippedReason).length;
    const failedCount = results.filter((r) => !r.ok && r.errors.length > 0).length;

    return NextResponse.json({
      success: true,
      syncedCount,
      failedCount,
      totalChecked: results.length,
      results
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
