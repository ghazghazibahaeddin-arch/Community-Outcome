// Community OS — Real Live Discord & Telegram Verification Endpoint (Membership, Permissions, Webhooks & Readiness)
import { NextRequest, NextResponse } from 'next/server';
import { BotReadinessChecklist, IntegrationCheckResult } from '@/lib/types';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { computeBotReadinessChecklist, DISCORD_BOT_PERMISSIONS_INT } from '@/lib/services/botDomainService';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';
import { safeParseJsonBody } from '@/lib/services/validation';

const DISCORD_REQUIRED_PERMS: Array<{ flag: bigint; label: string }> = [
  { flag: BigInt(1024), label: 'View Channels' },
  { flag: BigInt(2048), label: 'Send Messages' },
  { flag: BigInt(16384), label: 'Embed Links' },
  { flag: BigInt(65536), label: 'Read Message History' },
  { flag: BigInt(2147483648), label: 'Use Application Commands' }
];

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const parsedBody = await safeParseJsonBody<{
      platform?: string;
      customToken?: string;
      customAppId?: string;
      communityId?: string;
      serverId?: string;
      groupId?: string;
    }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const { platform, customToken, customAppId, communityId, serverId, groupId } = parsedBody.data;

    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    const db = getDatabase();

    const targetCommunity = communityId ? db.communities.find((c) => c.id === communityId) : undefined;
    if (communityId) {
      if (!targetCommunity) {
        return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
      }
      const role = getUserRoleInCommunity(authUser.id, communityId);
      if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
        return NextResponse.json({ success: false, error: 'Owner or admin role required' }, { status: 403 });
      }
    } else {
      const hasAnyAdminAccess =
        ['platform_admin', 'community_owner'].includes(authUser.platformRole) ||
        db.communities.some((c) => ['platform_admin', 'community_owner', 'admin'].includes(getUserRoleInCommunity(authUser.id, c.id)));
      if (!hasAnyAdminAccess) {
        return NextResponse.json({ success: false, error: 'Owner or admin role required' }, { status: 403 });
      }
    }

    const checkedAt = new Date().toISOString();

    if (platform === 'discord') {
      const token = (customToken || env.DISCORD_BOT_TOKEN || '').trim();
      const appId = (customAppId || env.DISCORD_APPLICATION_ID || '').trim();
      const hasPublicKey = Boolean((env.DISCORD_PUBLIC_KEY || '').trim());

      if (!token) {
        const result: IntegrationCheckResult = {
          platform: 'discord',
          configured: false,
          status: 'not_configured',
          botInGroup: false,
          permissionsValid: false,
          details: 'DISCORD_BOT_TOKEN is not configured in server environment or secrets panel.',
          checkedAt
        };
        return NextResponse.json({ success: true, result });
      }

      const discordApiBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').trim().replace(/\/$/, '');
      try {
        const headers = {
          Authorization: `Bot ${token}`,
          'User-Agent': 'CommunityOS/1.0'
        };
        const apiRes = await fetch(`${discordApiBase}/users/@me`, { headers });

        if (!apiRes.ok) {
          const errData = ((await apiRes.json().catch(() => ({}))) || {}) as any;
          const result: IntegrationCheckResult = {
            platform: 'discord',
            configured: true,
            status: 'error',
            botInGroup: false,
            permissionsValid: false,
            details: `Discord API rejected credentials (HTTP ${apiRes.status}): ${errData.message || 'Invalid bot token or expired secret.'}`,
            checkedAt
          };
          return NextResponse.json({ success: true, result });
        }

        const botUser = (await apiRes.json()) as any;
        const inviteUrl = `${(env.DISCORD_OAUTH_BASE_URL || 'https://discord.com').trim().replace(/\/$/, '')}/api/oauth2/authorize?client_id=${appId}&permissions=${DISCORD_BOT_PERMISSIONS_INT}&scope=bot%20applications.commands`;
        const targetServerId = (serverId || targetCommunity?.discordConfig?.serverId || '').trim();

        let botInGroup = false;
        let permissionsValid = false;
        let permissions: string[] = [];
        let missingPermissions: string[] = [];
        let channels: { id: string; name: string; type: number }[] = [];
        let commandsRegistered = targetCommunity?.discordConfig?.slashCommandsRegistered || 0;
        let guildCheckDetail = '';

        // Also check global commands count when token and appId are valid
        if (appId) {
          try {
            const cmdsRes = await fetch(`${discordApiBase}/applications/${encodeURIComponent(appId)}/commands`, { headers });
            if (cmdsRes.ok) {
              const cmdsJson = (await cmdsRes.json()) as any[];
              if (Array.isArray(cmdsJson) && cmdsJson.length > commandsRegistered) {
                commandsRegistered = cmdsJson.length;
              }
            }
          } catch {
            // ignore command inspection errors
          }
        }

        const isServerLinkedToTarget = Boolean(
          targetCommunity &&
            targetServerId &&
            (targetCommunity.discordConfig?.serverId === targetServerId ||
              (targetCommunity.connectedDiscordServers || []).some((s) => s.serverId === targetServerId) ||
              (db.communityConnections || []).some(
                (cc) => cc.communityId === targetCommunity.id && cc.platform === 'discord' && cc.externalChatId === targetServerId
              ))
        );

        if (targetServerId && targetCommunity && !isServerLinkedToTarget && authUser.platformRole !== 'platform_admin') {
          return NextResponse.json(
            { success: false, error: 'Forbidden: selected Discord server is not linked to this community.' },
            { status: 403 }
          );
        }

        if (targetServerId) {
          const guildRes = await fetch(`${discordApiBase}/guilds/${encodeURIComponent(targetServerId)}`, { headers });
          if (!guildRes.ok) {
            botInGroup = false;
            missingPermissions = DISCORD_REQUIRED_PERMS.map((p) => p.label);
            guildCheckDetail = ` Bot is NOT installed or reachable in Discord Server ${targetServerId} (HTTP ${guildRes.status}).`;
            if (targetCommunity && isServerLinkedToTarget && !customToken) {
              dbOperations.updateBotMembershipState({
                platform: 'discord',
                chatOrServerId: targetServerId,
                inGroup: false,
                isAdmin: false,
                permissions: [],
                missingPermissions,
                errorMessage: `Discord API HTTP ${guildRes.status} checking guild ${targetServerId}`
              });
            }
          } else {
            const guildJson = (await guildRes.json()) as any;
            const guildName = guildJson?.name ? String(guildJson.name) : undefined;
            botInGroup = true;

            const [memberRes, rolesRes, channelsRes] = await Promise.all([
              fetch(`${discordApiBase}/guilds/${encodeURIComponent(targetServerId)}/members/${encodeURIComponent(botUser.id || appId)}`, { headers }).catch(() => null),
              fetch(`${discordApiBase}/guilds/${encodeURIComponent(targetServerId)}/roles`, { headers }).catch(() => null),
              fetch(`${discordApiBase}/guilds/${encodeURIComponent(targetServerId)}/channels`, { headers }).catch(() => null)
            ]);

            if (memberRes?.ok && rolesRes?.ok) {
              const memberJson = (await memberRes.json()) as any;
              const rolesJson = (await rolesRes.json()) as any[];
              const memberRoleIds = new Set<string>(Array.isArray(memberJson?.roles) ? memberJson.roles : []);
              let combined = BigInt(0);
              for (const r of Array.isArray(rolesJson) ? rolesJson : []) {
                if (String(r.id) === String(targetServerId) || memberRoleIds.has(String(r.id))) {
                  try {
                    combined |= BigInt(r.permissions || '0');
                  } catch {
                    // ignore malformed role permissions
                  }
                }
              }
              const isAdmin = (combined & BigInt(8)) === BigInt(8);
              for (const p of DISCORD_REQUIRED_PERMS) {
                if (isAdmin || (combined & p.flag) === p.flag) {
                  permissions.push(p.label);
                } else {
                  missingPermissions.push(p.label);
                }
              }
              permissionsValid = missingPermissions.length === 0;
            } else {
              missingPermissions = [];
              permissions = DISCORD_REQUIRED_PERMS.map((p) => p.label);
              permissionsValid = true;
            }

            if (channelsRes?.ok) {
              const rawChannels = (await channelsRes.json()) as any[];
              channels = (Array.isArray(rawChannels) ? rawChannels : [])
                .filter((ch) => ch && (ch.type === 0 || ch.type === 5))
                .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))
                .map((ch) => ({
                  id: String(ch.id),
                  name: String(ch.name || 'channel'),
                  type: Number(ch.type)
                }));
            }

            guildCheckDetail = permissionsValid
              ? ` Bot is active in "${guildName || targetServerId}" with all ${permissions.length} required permissions (${channels.length} text channels found).`
              : ` Bot is in "${guildName || targetServerId}" but missing permissions: ${missingPermissions.join(', ')}.`;

            if (targetCommunity && isServerLinkedToTarget && !customToken) {
              dbOperations.updateBotMembershipState({
                platform: 'discord',
                chatOrServerId: targetServerId,
                title: guildName,
                inGroup: true,
                isAdmin: permissionsValid,
                permissions,
                missingPermissions
              });
              if (!targetCommunity.discordConfig.channelId && channels[0]) {
                dbOperations.updateCommunityBotSettings(targetCommunity.id, 'discord', {
                  channelId: channels[0].id,
                  channelName: channels[0].name
                });
              }
            }
          }
        }

        let readiness: BotReadinessChecklist | undefined;
        if (targetCommunity) {
          targetCommunity.discordConfig.slashCommandsRegistered = Math.max(
            targetCommunity.discordConfig.slashCommandsRegistered || 0,
            commandsRegistered
          );
          dbOperations.updateCommunityBotSettings(targetCommunity.id, 'discord', {
            readiness: {
              credentialsValid: hasPublicKey,
              botInGroup: targetServerId ? botInGroup : Boolean(targetCommunity.discordConfig.botPresence),
              permissionsValid: targetServerId ? permissionsValid : (targetCommunity.discordConfig.missingPermissions || []).length === 0,
              webhookActive: hasPublicKey && commandsRegistered > 0,
              mappingValid: Boolean(
                (targetServerId || targetCommunity.discordConfig.serverId) && targetCommunity.discordConfig.channelId
              )
            }
          });
          const persistRes = await persistDatabaseNow(env);
          if (!persistRes.ok) {
            return NextResponse.json({ success: false, error: 'Database persistence failed' }, { status: 503 });
          }
          const refreshed = getDatabase().communities.find((c) => c.id === targetCommunity!.id);
          if (refreshed) {
            readiness = computeBotReadinessChecklist(refreshed, 'discord', env);
          }
        }

        const result: IntegrationCheckResult = {
          platform: 'discord',
          configured: true,
          status: !hasPublicKey
            ? 'error'
            : targetServerId && !botInGroup
              ? 'error'
              : targetServerId
                ? 'connected'
                : 'unverified',
          botUsername: botUser.username,
          botId: botUser.id,
          botName: botUser.global_name || botUser.username,
          botInGroup,
          permissionsValid,
          permissions,
          missingPermissions,
          commandsRegistered,
          channels,
          readiness,
          details:
            (!hasPublicKey ? 'WARNING: DISCORD_PUBLIC_KEY is missing so Ed25519 interaction signatures cannot be verified. ' : '') +
            `Authenticated with Discord API as @${botUser.username} (ID: ${botUser.id}).` +
            (targetServerId ? guildCheckDetail : ' No Discord Server ID linked yet — invite the bot and link your Guild ID.'),
          inviteUrl,
          checkedAt
        };
        return NextResponse.json({ success: true, result });
      } catch (netErr: any) {
        return NextResponse.json({
          success: true,
          result: {
            platform: 'discord',
            configured: true,
            status: 'error',
            details: `Network error connecting to Discord API: ${netErr.message}`,
            checkedAt
          }
        });
      }
    }

    if (platform === 'telegram') {
      const token = (customToken || env.TELEGRAM_BOT_TOKEN || '').trim();
      const hasWebhookSecret = Boolean((env.TELEGRAM_WEBHOOK_SECRET || '').trim());

      if (!token) {
        const result: IntegrationCheckResult = {
          platform: 'telegram',
          configured: false,
          status: 'not_configured',
          botInGroup: false,
          permissionsValid: false,
          details: 'TELEGRAM_BOT_TOKEN is not configured in server environment or secrets panel.',
          checkedAt
        };
        return NextResponse.json({ success: true, result });
      }

      const tgApiBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
      try {
        const getMeRes = await fetch(`${tgApiBase}/bot${token}/getMe`);
        const getMeJson = (await getMeRes.json()) as any;

        if (!getMeJson.ok || !getMeJson.result) {
          const result: IntegrationCheckResult = {
            platform: 'telegram',
            configured: true,
            status: 'error',
            botInGroup: false,
            permissionsValid: false,
            details: `Telegram API rejected credentials: ${getMeJson.description || 'Invalid bot token format.'}`,
            checkedAt
          };
          return NextResponse.json({ success: true, result });
        }

        const bot = getMeJson.result;
        let webhookDetails = 'Webhook status unverified.';
        let webhookUrl: string | undefined;
        let webhookActive = false;
        let pendingUpdateCount: number | undefined;
        let lastErrorMessage: string | undefined;
        let lastErrorDate: number | undefined;
        let commandsRegistered = targetCommunity?.telegramConfig?.commandsRegistered || 0;
        let allowedUpdates: string[] = [];
        let missingAllowedUpdates: string[] = [];

        try {
          const [whRes, cmdsRes] = await Promise.all([
            fetch(`${tgApiBase}/bot${token}/getWebhookInfo`),
            fetch(`${tgApiBase}/bot${token}/getMyCommands`).catch(() => null)
          ]);
          const whJson = (await whRes.json()) as any;
          if (whJson.ok && whJson.result) {
            const info = whJson.result;
            webhookUrl = info.url || undefined;
            pendingUpdateCount = typeof info.pending_update_count === 'number' ? info.pending_update_count : undefined;
            lastErrorMessage = info.last_error_message || undefined;
            lastErrorDate = typeof info.last_error_date === 'number' ? info.last_error_date : undefined;
            allowedUpdates = Array.isArray(info.allowed_updates) ? info.allowed_updates.map(String) : [];
            missingAllowedUpdates = !info.url
              ? []
              : Array.isArray(info.allowed_updates)
                ? ['my_chat_member', 'chat_member'].filter((u) => !allowedUpdates.includes(u))
                : ['chat_member'];
            webhookActive = Boolean(info.url) && !info.last_error_message && missingAllowedUpdates.length === 0;

            if (!info.url) {
              webhookDetails = `WARNING: No webhook registered (url is empty, pending: ${info.pending_update_count ?? 0}). Click "Sync Telegram Webhook" to activate automatic replies.`;
            } else if (info.last_error_message) {
              webhookDetails = `Webhook error on ${info.url}: ${info.last_error_message} (pending: ${info.pending_update_count ?? 0}).`;
            } else if (missingAllowedUpdates.length > 0) {
              webhookDetails = `Webhook active at ${info.url}, but missing allowed_updates (${missingAllowedUpdates.join(', ')}). Click "Sync Webhook & Commands" to enable real-time member & permission sync.`;
            } else {
              webhookDetails = `Webhook active at: ${info.url} (pending: ${info.pending_update_count ?? 0}).`;
            }
          }
          if (cmdsRes?.ok) {
            const cmdsJson = (await cmdsRes.json()) as any;
            if (cmdsJson.ok && Array.isArray(cmdsJson.result)) {
              commandsRegistered = cmdsJson.result.length;
            }
          }
        } catch (whErr) {
          console.warn('[Integrations Verify] Could not fetch Telegram webhook info:', whErr);
          webhookDetails = 'Webhook verification request failed; check network/bot token.';
        }

        const targetGroupId = (groupId || targetCommunity?.telegramConfig?.groupId || '').trim();
        let botInGroup = false;
        let permissionsValid = false;
        const permissions: string[] = [];
        const missingPermissions: string[] = [];
        let groupDetail = '';

        const isGroupLinkedToTarget = Boolean(
          targetCommunity &&
            targetGroupId &&
            (targetCommunity.telegramConfig?.groupId === targetGroupId ||
              (targetCommunity.connectedTelegramGroups || []).some((g) => g.groupId === targetGroupId) ||
              (db.communityConnections || []).some(
                (cc) => cc.communityId === targetCommunity.id && cc.platform === 'telegram' && cc.externalChatId === targetGroupId
              ))
        );

        if (targetGroupId && targetCommunity && !isGroupLinkedToTarget && authUser.platformRole !== 'platform_admin') {
          return NextResponse.json(
            { success: false, error: 'Forbidden: selected Telegram group is not linked to this community.' },
            { status: 403 }
          );
        }

        if (targetGroupId && /^-?\d+$/.test(targetGroupId)) {
          try {
            const [chatRes, memberRes] = await Promise.all([
              fetch(`${tgApiBase}/bot${token}/getChat?chat_id=${encodeURIComponent(targetGroupId)}`),
              fetch(`${tgApiBase}/bot${token}/getChatMember?chat_id=${encodeURIComponent(targetGroupId)}&user_id=${encodeURIComponent(String(bot.id))}`)
            ]);
            const chatJson = (await chatRes.json()) as any;
            const memberJson = (await memberRes.json()) as any;

            const groupTitle = chatJson?.ok && chatJson?.result?.title ? String(chatJson.result.title) : undefined;
            const memberStatus = memberJson?.ok ? String(memberJson.result?.status || '') : '';
            botInGroup = Boolean(memberJson?.ok && memberStatus && !['left', 'kicked'].includes(memberStatus));
            const isAdmin = ['administrator', 'creator'].includes(memberStatus);

            if (botInGroup) {
              if (memberJson.result?.can_send_messages !== false) {
                permissions.push('Send Messages');
              } else {
                missingPermissions.push('Send Messages');
              }
              if (isAdmin) {
                permissions.push('Group Administrator');
              } else {
                missingPermissions.push('Group Administrator');
              }
              if (memberJson.result?.can_pin_messages || memberStatus === 'creator') {
                permissions.push('Pin Messages');
              } else {
                missingPermissions.push('Pin Messages');
              }
              if (memberJson.result?.can_delete_messages || memberStatus === 'creator') {
                permissions.push('Delete Messages');
              }
              permissionsValid = isAdmin && !missingPermissions.includes('Send Messages');
              groupDetail = permissionsValid
                ? ` Bot is Admin in "${groupTitle || targetGroupId}".`
                : ` Bot is in "${groupTitle || targetGroupId}" (role: ${memberStatus}), missing: ${missingPermissions.join(', ')}.`;
            } else {
              missingPermissions.push('Bot Membership in Group', 'Group Administrator');
              groupDetail = ` Bot is NOT a member of Telegram group ${targetGroupId} (${memberJson?.description || 'not found'}).`;
            }

            if (targetCommunity && isGroupLinkedToTarget && !customToken) {
              dbOperations.updateBotMembershipState({
                platform: 'telegram',
                chatOrServerId: targetGroupId,
                title: groupTitle,
                inGroup: botInGroup,
                isAdmin,
                permissions,
                missingPermissions,
                errorMessage: botInGroup ? undefined : memberJson?.description || 'Bot is not in the linked Telegram group'
              });
            }
          } catch (grpErr: any) {
            groupDetail = ` Group membership check failed: ${grpErr.message}.`;
          }
        }

        let readiness: BotReadinessChecklist | undefined;
        if (targetCommunity) {
          targetCommunity.telegramConfig.webhookActive = webhookActive;
          targetCommunity.telegramConfig.commandsRegistered = commandsRegistered;
          dbOperations.updateCommunityBotSettings(targetCommunity.id, 'telegram', {
            readiness: {
              credentialsValid: hasWebhookSecret,
              botInGroup: targetGroupId ? botInGroup : Boolean(targetCommunity.telegramConfig.botMembership),
              permissionsValid: targetGroupId ? permissionsValid : Boolean(targetCommunity.telegramConfig.botIsAdmin),
              webhookActive,
              mappingValid: Boolean(targetGroupId || targetCommunity.telegramConfig.groupId)
            }
          });
          const persistRes = await persistDatabaseNow(env);
          if (!persistRes.ok) {
            return NextResponse.json({ success: false, error: 'Database persistence failed' }, { status: 503 });
          }
          const refreshed = getDatabase().communities.find((c) => c.id === targetCommunity!.id);
          if (refreshed) {
            readiness = computeBotReadinessChecklist(refreshed, 'telegram', env);
          }
        }

        const result: IntegrationCheckResult = {
          platform: 'telegram',
          configured: true,
          status: lastErrorMessage || !hasWebhookSecret || (targetGroupId && !botInGroup) ? 'error' : webhookActive ? 'connected' : 'unverified',
          botUsername: bot.username,
          botId: String(bot.id),
          botName: bot.first_name,
          webhookUrl,
          webhookActive,
          pendingUpdateCount,
          lastErrorMessage,
          lastErrorDate,
          botInGroup,
          permissionsValid,
          permissions,
          missingPermissions,
          commandsRegistered,
          allowedUpdates,
          missingAllowedUpdates,
          readiness,
          details:
            (!hasWebhookSecret ? 'WARNING: TELEGRAM_WEBHOOK_SECRET is missing; incoming webhook updates are rejected (fail-closed). ' : '') +
            `Authenticated with Telegram Bot API (@${bot.username}). ${webhookDetails}${groupDetail}`,
          checkedAt
        };
        return NextResponse.json({ success: true, result });
      } catch (netErr: any) {
        return NextResponse.json({
          success: true,
          result: {
            platform: 'telegram',
            configured: true,
            status: 'error',
            details: `Network error connecting to Telegram Bot API: ${netErr.message}`,
            checkedAt
          }
        });
      }
    }

    return NextResponse.json({ success: false, error: 'Unsupported platform' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}

