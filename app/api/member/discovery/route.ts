// Community OS — Member Identity & Verified Community Discovery Endpoint
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { DISCORD_DISCOVERY_COOKIE_NAME, verifyCookiePayload } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';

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

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json(
        { success: false, error: 'Authentication required for community discovery.' },
        { status: 401 }
      );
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
        discordServerName: entry.community.discordConfig?.serverName,
        telegramConnected: Boolean(entry.community.telegramConfig?.connected),
        telegramGroupTitle: entry.community.telegramConfig?.groupTitle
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

    return NextResponse.json({
      success: true,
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
        inactiveMemberships: context.inactiveMemberships,
        manageableDiscordGuilds: matchesUser ? cookiePayload?.manageableGuilds || [] : [],
        unintegratedDiscordGuilds: matchesUser ? cookiePayload?.unintegratedGuilds || [] : [],
        blockedOrRevokedNotices: matchesUser ? cookiePayload?.blockedOrRevoked || [] : []
      }
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
