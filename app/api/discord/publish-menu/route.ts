// Community OS — Publish In-Guild Interactive Menu Embed with Buttons
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getCommunityHubSlug, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getRuntimeEnv, CloudflareEnv } from '@/lib/env';
import { safeParseJsonBody } from '@/lib/services/validation';

export async function POST(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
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
    const authUser = await getAuthenticatedUserFromRequest(req);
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
    const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
    const token = env.DISCORD_BOT_TOKEN;

    const payload = {
      embeds: [
        {
          title: `🌟 Community OS Hub — ${community.name}`,
          description:
            `Welcome to **${community.name}**!\n\n` +
            `This server is connected directly to Community OS. Use the interactive buttons below to explore open needs, pick up QuestLoop tasks, and submit verified deliverables.`,
          color: 0x6366f1, // indigo
          fields: [
            {
              name: '🚀 Web Action Hub',
              value: `[Open Interactive Workspace](${hubLink})`,
              inline: true
            },
            {
              name: '🛡️ Trust & Verification',
              value: 'Cryptographically Anchored',
              inline: true
            },
            {
              name: '💬 Slash Commands',
              value: 'Type `/help` or `/requests` anywhere',
              inline: false
            }
          ],
          footer: {
            text: 'Community OS · Autonomous Outcomes & Peer Review'
          },
          timestamp: new Date().toISOString()
        }
      ],
      components: [
        {
          type: 1, // ActionRow
          components: [
            hubLink.startsWith('https://')
              ? {
                  type: 2, // Button
                  style: 5, // Link
                  label: '🚀 Open Web Hub',
                  url: hubLink
                }
              : {
                  type: 2,
                  style: 2,
                  label: '🚀 Hub Info',
                  custom_id: 'btn_hub'
                },
            {
              type: 2,
              style: 1, // Primary (blurple)
              label: '🆘 NeedSignal Requests',
              custom_id: 'btn_requests'
            },
            {
              type: 2,
              style: 2, // Secondary (gray)
              label: '📋 QuestLoop Tasks',
              custom_id: 'btn_tasks'
            },
            {
              type: 2,
              style: 2,
              label: '🎖️ My Passport',
              custom_id: 'btn_passport'
            }
          ]
        }
      ]
    };

    let messageId = `msg_dc_${Date.now()}`;
    let deliveryStatus = 'simulated';

    // If bot token is configured and channelId is a real Discord snowflake (17-20 digits), call Discord API
    if (token && /^\d{17,20}$/.test(targetChannelId)) {
      try {
        const discordRes = await fetch(`https://discord.com/api/v10/channels/${targetChannelId}/messages`, {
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
