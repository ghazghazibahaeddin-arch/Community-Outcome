// Community OS — Member & Owner Identity + Verified Community/Target Discovery Endpoint
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { getBillingWorkspaceSummary } from '@/lib/services/subscriptionService';
import { DISCORD_DISCOVERY_COOKIE_NAME, verifyCookiePayload } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { getPendingTelegramGroupSelection } from '@/lib/services/telegramChatPicker';

interface DiscordDiscoveryCookiePayload {
  userId?: string;
  manageableGuilds?: Array<{
    id: string;
    name: string;
    isOwner: boolean;
  }>;
  unintegratedGuilds?: Array<{
    guildId: string;
    guildName: string;
    reason: 'not_linked' | 'bot_not_installed' | 'integration_inactive';
  }>;
  blockedOrRevoked?: Array<{
    communityId: string;
    communityName: string;
    status: string;
    reason: string;
  }>;
  createdAt?: number;
}

export async function GET(req: NextRequest, _context?: unknown) {
  const ctx = _context as { env?: Record<string, unknown> } | undefined;
  const env = await resolveRuntimeEnvAsync(ctx?.env || ctx);
  try {
    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json(
        { success: false, error: 'Authentication required for community discovery.' },
        { status: 401 }
      );
    }

    const db = getDatabase();
    const shouldRefresh = req.nextUrl.searchParams.get('refresh') === '1';
    const tgToken = String(env.TELEGRAM_BOT_TOKEN || '').trim();
    const tgApiBase = String(env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
    const dcToken = String(env.DISCORD_BOT_TOKEN || '').trim();
    const dcApiBase = String(env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').trim().replace(/\/$/, '');

    // Opportunistic safe Telegram group sync on ?refresh=1 ONLY when no webhook is active
    if (shouldRefresh && tgToken && authUser.identities?.telegramId) {
      try {
        const whRes = await fetch(`${tgApiBase}/bot${tgToken}/getWebhookInfo`, {
          signal: AbortSignal.timeout(3000)
        });
        if (whRes.ok) {
          const whJson = (await whRes.json()) as { ok?: boolean; result?: { url?: string } };
          if (whJson?.ok && !whJson.result?.url) {
            const updRes = await fetch(
              `${tgApiBase}/bot${tgToken}/getUpdates?limit=20&allowed_updates=${encodeURIComponent(
                JSON.stringify(['my_chat_member', 'message'])
              )}`,
              { signal: AbortSignal.timeout(3500) }
            );
            if (updRes.ok) {
              const updJson = (await updRes.json()) as {
                ok?: boolean;
                result?: Array<{
                  my_chat_member?: {
                    chat?: { id?: number | string; type?: string; title?: string };
                    from?: { id?: number | string };
                    new_chat_member?: { status?: string };
                  };
                  message?: {
                    chat?: { id?: number | string; type?: string; title?: string };
                    from?: { id?: number | string };
                  };
                }>;
              };
              if (updJson?.ok && Array.isArray(updJson.result)) {
                for (const item of updJson.result) {
                  const mcm = item.my_chat_member;
                  if (mcm?.chat?.id && ['group', 'supergroup'].includes(String(mcm.chat.type || ''))) {
                    const st = String(mcm.new_chat_member?.status || '');
                    const inGroup = st === 'member' || st === 'administrator' || st === 'creator';
                    dbOperations.recordDiscoveredBotChat({
                      platform: 'telegram',
                      chatId: String(mcm.chat.id),
                      title: mcm.chat.title,
                      inGroup,
                      isAdmin: st === 'administrator' || st === 'creator',
                      actorExternalUserId: mcm.from?.id ? String(mcm.from.id) : undefined
                    });
                  }
                  const msg = item.message;
                  if (msg?.chat?.id && ['group', 'supergroup'].includes(String(msg.chat.type || ''))) {
                    dbOperations.recordDiscoveredBotChat({
                      platform: 'telegram',
                      chatId: String(msg.chat.id),
                      title: msg.chat.title,
                      inGroup: true,
                      isAdmin: true,
                      actorExternalUserId: msg.from?.id ? String(msg.from.id) : undefined,
                      preserveAdminIfUnset: true
                    });
                  }
                }
              }
            }
          }
        }
      } catch {
        // Non-fatal: continue with persisted bot discovery state
      }
    }

    const context = dbOperations.getMemberDiscoveryContext(authUser.id);
    const cookieRaw = req.cookies.get(DISCORD_DISCOVERY_COOKIE_NAME)?.value;
    const cookiePayload = verifyCookiePayload<DiscordDiscoveryCookiePayload>(cookieRaw, env);
    const matchesUser =
      cookiePayload &&
      (!cookiePayload.userId || cookiePayload.userId === authUser.id) &&
      (!cookiePayload.createdAt || Date.now() - cookiePayload.createdAt < 30 * 60 * 1000);

    const verifiedCommunities = context.verifiedCommunities.map((entry) => ({
      community: {
        id: entry.community.id,
        name: entry.community.name,
        slug: entry.community.slug,
        category: entry.community.category,
        description: entry.community.description,
        avatar: entry.community.avatar,
        ownerId: entry.community.ownerId,
        discordConnected: Boolean(entry.community.discordConfig?.connected),
        discordServerId: entry.community.discordConfig?.connected ? entry.community.discordConfig.serverId || null : null,
        discordServerName: entry.community.discordConfig?.serverName,
        connectedDiscordServers: (entry.community.connectedDiscordServers || []).map((s) => ({
          serverId: s.serverId,
          serverName: s.serverName
        })),
        telegramConnected: Boolean(entry.community.telegramConfig?.connected),
        telegramGroupId: entry.community.telegramConfig?.connected ? entry.community.telegramConfig.groupId || null : null,
        telegramGroupTitle: entry.community.telegramConfig?.groupTitle,
        connectedTelegramGroups: (entry.community.connectedTelegramGroups || []).map((g) => ({
          groupId: g.groupId,
          groupTitle: g.groupTitle
        }))
      },
      role: entry.role,
      status: entry.status,
      verificationMethod: entry.verificationMethod,
      verifiedAt: entry.verifiedAt,
      lastVerifiedAt: entry.lastVerifiedAt,
      platforms: entry.platforms
    }));

    const routingHint =
      verifiedCommunities.length === 1
        ? 'single_community'
        : verifiedCommunities.length > 1
          ? 'select_community'
          : 'no_community';

    const activeCommunityId =
      verifiedCommunities.length === 1 ? verifiedCommunities[0].community.id : null;

    const memberDiscovery = {
      totalCommunities: verifiedCommunities.length,
      hasMultiple: verifiedCommunities.length > 1,
      discordCount: verifiedCommunities.filter(
        (v) => v.community.discordConnected || (v.community.connectedDiscordServers || []).length > 0
      ).length,
      telegramCount: verifiedCommunities.filter(
        (v) => v.community.telegramConnected || (v.community.connectedTelegramGroups || []).length > 0
      ).length,
      webCount: verifiedCommunities.filter(
        (v) =>
          !v.community.discordConnected &&
          !v.community.telegramConnected &&
          (v.community.connectedDiscordServers || []).length === 0 &&
          (v.community.connectedTelegramGroups || []).length === 0
      ).length
    };

    // ─── Strict Owner Discovery (Platform Persona + Exact Servers/Groups) ───
    const hasDiscord = Boolean(authUser.identities?.discordId);
    const hasTelegram = Boolean(authUser.identities?.telegramId);
    const persona: 'both' | 'telegram_only' | 'discord_only' | 'email_only' =
      hasDiscord && hasTelegram
        ? 'both'
        : hasTelegram
          ? 'telegram_only'
          : hasDiscord
            ? 'discord_only'
            : 'email_only';

    const ownedComms = (db.communities || []).filter((c) => c.ownerId === authUser.id);
    const ownedCommunitiesSummary = ownedComms.map((c) => ({
      id: c.id,
      name: c.name,
      discordServerId: c.discordConfig?.connected ? c.discordConfig.serverId || null : null,
      discordServerName: c.discordConfig?.connected ? c.discordConfig.serverName || null : null,
      telegramGroupId: c.telegramConfig?.connected ? c.telegramConfig.groupId || null : null,
      telegramGroupTitle: c.telegramConfig?.connected ? c.telegramConfig.groupTitle || null : null
    }));

    const discordServerCandidates = new Map<
      string,
      { serverId: string; name: string; isOwner: boolean }
    >();

    if (hasDiscord) {
      if (matchesUser && Array.isArray(cookiePayload?.manageableGuilds)) {
        for (const g of cookiePayload.manageableGuilds) {
          if (g?.id) {
            discordServerCandidates.set(String(g.id), {
              serverId: String(g.id),
              name: String(g.name || `Discord Server (${g.id})`),
              isOwner: Boolean(g.isOwner)
            });
          }
        }
      }
      const persistedGuildState = (db.botConversationStates || []).find(
        (s) => s.platform === 'discord' && s.externalUserId === authUser.id && s.chatId === '__manageable_guilds__'
      );
      const savedGuilds = Array.isArray(persistedGuildState?.payload?.guilds)
        ? (persistedGuildState!.payload!.guilds as Array<{ id?: string; name?: string; isOwner?: boolean }>)
        : [];
      for (const g of savedGuilds) {
        if (g?.id && !discordServerCandidates.has(String(g.id))) {
          discordServerCandidates.set(String(g.id), {
            serverId: String(g.id),
            name: String(g.name || `Discord Server (${g.id})`),
            isOwner: Boolean(g.isOwner)
          });
        }
      }
      for (const c of ownedComms) {
        if (c.discordConfig?.serverId && !discordServerCandidates.has(String(c.discordConfig.serverId))) {
          discordServerCandidates.set(String(c.discordConfig.serverId), {
            serverId: String(c.discordConfig.serverId),
            name: c.discordConfig.serverName || c.name,
            isOwner: true
          });
        }
        for (const s of c.connectedDiscordServers || []) {
          if (s.serverId && !discordServerCandidates.has(String(s.serverId))) {
            discordServerCandidates.set(String(s.serverId), {
              serverId: String(s.serverId),
              name: s.serverName || c.name,
              isOwner: true
            });
          }
        }
      }
    }

    const discordServersRaw = await Promise.all(
      Array.from(discordServerCandidates.values()).map(async (cand) => {
        const linkedComm = (db.communities || []).find(
          (c) =>
            (c.discordConfig?.connected && c.discordConfig.serverId === cand.serverId) ||
            (c.connectedDiscordServers || []).some((s) => s.serverId === cand.serverId)
        );
        if (linkedComm && linkedComm.ownerId !== authUser.id) {
          return null;
        }
        let botPresent = Boolean(linkedComm?.discordConfig?.botPresence);
        if (dcToken) {
          try {
            const gRes = await fetch(`${dcApiBase}/guilds/${encodeURIComponent(cand.serverId)}`, {
              headers: { Authorization: `Bot ${dcToken}` },
              signal: AbortSignal.timeout(3000)
            });
            botPresent = gRes.ok;
          } catch {
            // keep existing persisted indicator
          }
        }
        return {
          serverId: cand.serverId,
          name: cand.name,
          isOwner: cand.isOwner,
          botPresent,
          linkedCommunityId: linkedComm ? linkedComm.id : null,
          linkedCommunityName: linkedComm ? linkedComm.name : null,
          ownedByCurrentUser: Boolean(linkedComm && linkedComm.ownerId === authUser.id)
        };
      })
    );
    const discordServers = discordServersRaw.filter(
      (item): item is NonNullable<typeof item> => item !== null
    );

    const cleanUserTgId = String(authUser.identities?.telegramId || '').replace(/^tg_/, '').trim();
    const telegramGroupCandidates = new Map<
      string,
      {
        groupId: string;
        title: string;
        inGroup: boolean;
        botIsAdmin: boolean;
        actorExternalUserId?: string;
        ownedComm?: (typeof ownedComms)[number];
      }
    >();

    if (hasTelegram && cleanUserTgId) {
      for (const c of ownedComms) {
        if (c.telegramConfig?.groupId) {
          const gid = String(c.telegramConfig.groupId);
          telegramGroupCandidates.set(gid, {
            groupId: gid,
            title: c.telegramConfig.groupTitle || c.name,
            inGroup: true,
            botIsAdmin: c.telegramConfig.botIsAdmin !== false,
            ownedComm: c
          });
        }
        for (const g of c.connectedTelegramGroups || []) {
          if (g.groupId && !telegramGroupCandidates.has(String(g.groupId))) {
            telegramGroupCandidates.set(String(g.groupId), {
              groupId: String(g.groupId),
              title: g.groupTitle || c.name,
              inGroup: true,
              botIsAdmin: c.telegramConfig?.botIsAdmin !== false,
              ownedComm: c
            });
          }
        }
      }

      for (const s of db.botConversationStates || []) {
        if (s.platform === 'telegram' && s.externalUserId === '__discovered_chat__' && Number(s.chatId) < 0) {
          const gid = String(s.chatId);
          if (!telegramGroupCandidates.has(gid)) {
            telegramGroupCandidates.set(gid, {
              groupId: gid,
              title: String(s.payload?.title || `Telegram Group (${gid})`),
              inGroup: s.payload?.inGroup !== false,
              botIsAdmin: Boolean(s.payload?.isAdmin ?? true),
              actorExternalUserId: s.payload?.actorExternalUserId ? String(s.payload.actorExternalUserId) : undefined
            });
          }
        }
      }
    }

    const telegramGroupsRaw = await Promise.all(
      Array.from(telegramGroupCandidates.values()).map(async (cand) => {
        const linkedComm =
          cand.ownedComm ||
          (db.communities || []).find(
            (c) =>
              (c.telegramConfig?.connected && c.telegramConfig.groupId === cand.groupId) ||
              (c.connectedTelegramGroups || []).some((g) => g.groupId === cand.groupId)
          );
        if (linkedComm && linkedComm.ownerId !== authUser.id) {
          return null;
        }
        if (linkedComm && linkedComm.ownerId === authUser.id) {
          return {
            groupId: cand.groupId,
            title: cand.title,
            isAdmin: true,
            botInGroup: true,
            botIsAdmin: linkedComm.telegramConfig?.botIsAdmin !== false,
            linkedCommunityId: linkedComm.id,
            linkedCommunityName: linkedComm.name,
            ownedByCurrentUser: true
          };
        }

        // Unlinked discovered group: MUST verify user is creator or administrator (fail-closed)
        let userIsAdmin = false;
        if (tgToken && cleanUserTgId) {
          try {
            const cmRes = await fetch(
              `${tgApiBase}/bot${tgToken}/getChatMember?chat_id=${encodeURIComponent(
                cand.groupId
              )}&user_id=${encodeURIComponent(cleanUserTgId)}`,
              { signal: AbortSignal.timeout(3500) }
            );
            if (cmRes.ok) {
              const cmJson = (await cmRes.json()) as { ok?: boolean; result?: { status?: string } };
              const status = cmJson?.result?.status;
              userIsAdmin = Boolean(cmJson?.ok && (status === 'creator' || status === 'administrator'));
            }
          } catch {
            userIsAdmin = false;
          }
        } else {
          const cleanActor = String(cand.actorExternalUserId || '').replace(/^tg_/, '').trim();
          userIsAdmin = Boolean(cleanActor && cleanActor === cleanUserTgId);
        }

        if (!userIsAdmin) {
          return null;
        }

        return {
          groupId: cand.groupId,
          title: cand.title,
          isAdmin: true,
          botInGroup: cand.inGroup,
          botIsAdmin: cand.botIsAdmin,
          linkedCommunityId: null,
          linkedCommunityName: null,
          ownedByCurrentUser: false
        };
      })
    );
    const telegramGroups = telegramGroupsRaw.filter(
      (item): item is NonNullable<typeof item> => item !== null
    );

    const telegramBotUsername = String(env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot')
      .trim()
      .replace(/^@/, '');

    const wsSummary = getBillingWorkspaceSummary(authUser.id);

    const pendingTelegramGroup = getPendingTelegramGroupSelection(authUser.id);
    const pendingDiscordState = (db.botConversationStates || []).find(
      (s) => s.platform === 'discord' && s.externalUserId === authUser.id && s.flow === 'dc_connect_guild_pending'
    );
    const pendingDiscordGuild =
      pendingDiscordState &&
      (!pendingDiscordState.expiresAt || new Date(pendingDiscordState.expiresAt).getTime() > Date.now()) &&
      pendingDiscordState.payload?.guildId
        ? {
            guildId: String(pendingDiscordState.payload.guildId),
            serverName: String(pendingDiscordState.payload.serverName || `Discord Server (${pendingDiscordState.payload.guildId})`),
            channelId: pendingDiscordState.payload.channelId ? String(pendingDiscordState.payload.channelId) : undefined,
            channelName: pendingDiscordState.payload.channelName ? String(pendingDiscordState.payload.channelName) : undefined,
            grantedPermissions: Array.isArray(pendingDiscordState.payload.grantedPermissions)
              ? (pendingDiscordState.payload.grantedPermissions as string[])
              : [],
            missingPermissions: Array.isArray(pendingDiscordState.payload.missingPermissions)
              ? (pendingDiscordState.payload.missingPermissions as string[])
              : []
          }
        : null;

    const ownerDiscovery = {
      persona,
      workspaceTier: wsSummary.effectiveTier,
      communityMode: wsSummary.workspace.communityMode,
      limits: {
        maxTelegramGroups: wsSummary.telegramGroupsLimit,
        maxDiscordServers: wsSummary.discordServersLimit,
        maxCommunities: wsSummary.communitiesLimit,
        maxMonthlyActiveMembers: wsSummary.mamLimit
      },
      telegramBotUsername,
      telegramStartGroupUrl: `https://t.me/${telegramBotUsername}?startgroup=owner_${authUser.id}`,
      telegramPickerOwnerUrl: `https://t.me/${telegramBotUsername}?start=pick_owner_group`,
      telegramPickerMemberUrl: `https://t.me/${telegramBotUsername}?start=pick_group`,
      pendingTelegramGroup,
      pendingDiscordGuild,
      ownedCommunities: ownedCommunitiesSummary,
      discordServers,
      telegramGroups
    };

    return NextResponse.json({
      success: true,
      ownerDiscovery,
      memberDiscovery,
      discovery: {
        userId: authUser.id,
        identities: {
          discordId: authUser.identities?.discordId || null,
          discordUsername: authUser.identities?.discordUsername || null,
          telegramId: authUser.identities?.telegramId || null,
          telegramUsername: authUser.identities?.telegramUsername || null
        },
        routingHint,
        activeCommunityId,
        verifiedCommunities,
        memberDiscovery,
        inactiveMemberships: context.inactiveMemberships,
        manageableDiscordGuilds: matchesUser ? cookiePayload?.manageableGuilds || [] : [],
        unintegratedDiscordGuilds: matchesUser ? cookiePayload?.unintegratedGuilds || [] : [],
        blockedOrRevokedNotices: matchesUser ? cookiePayload?.blockedOrRevoked || [] : [],
        ownerDiscovery
      }
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
