// Community OS — Publish In-Guild Interactive Menu Embed with Buttons
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { buildDiscordHubMessage } from '@/lib/services/botDomainService';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { safeParseJsonBody } from '@/lib/services/validation';

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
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

    const targetChannelId = channelId?.trim() || community.discordConfig.channelId || 'ch_actions_main';
    const appUrl = getVerifiedAppUrl(env);
    const token = env.DISCORD_BOT_TOKEN;
    const payload = buildDiscordHubMessage(community, null, appUrl);

    let messageId = `msg_dc_${Date.now()}`;
    let deliveryStatus = 'simulated';
    const dcBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').trim().replace(/\/$/, '');

    // If bot token is configured and channelId is a real Discord snowflake (17-22 digits), call Discord API
    if (token && /^\d{17,22}$/.test(targetChannelId)) {
      try {
        const discordRes = await fetch(`${dcBase}/channels/${targetChannelId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bot ${token.trim()}`,
            'Content-Type': 'application/json',
            'User-Agent': 'CommunityOS/1.0 (https://community-outcome.ghazghazibahaeddin.workers.dev)'
          },
          body: JSON.stringify(payload)
        });

        if (discordRes.ok) {
          const sentMsg = (await discordRes.json()) as any;
          messageId = sentMsg.id;
          deliveryStatus = 'live_published';
        } else {
          const errData = ((await discordRes.json().catch(() => ({}))) || {}) as any;
          return NextResponse.json({
            success: false,
            error: `Discord API Error (HTTP ${discordRes.status}): ${errData.message || 'Check bot permissions in channel'}`
          }, { status: 400 });
        }
      } catch (netErr: any) {
        return NextResponse.json({
          success: false,
          error: `Network error publishing to Discord: ${netErr.message}`
        }, { status: 500 });
      }
    }

    dbOperations.saveMenuMessage(communityId, 'discord', messageId, targetChannelId);
    await persistDatabaseNow(env);

    return NextResponse.json({
      success: true,
      messageId,
      channelId: targetChannelId,
      deliveryStatus,
      publishedAt: new Date().toISOString(),
      details: `Interactive action menu published successfully to Discord channel ${targetChannelId}.`
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
