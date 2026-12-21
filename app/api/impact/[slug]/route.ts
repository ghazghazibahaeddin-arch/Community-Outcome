import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, getCommunityHubSlug, getDatabase } from '@/lib/db/store';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ slug: string }>; env?: any }
) {
  const env = await resolveRuntimeEnvAsync(context?.env || context);
  try {
    const { slug } = await context.params;
    let decoded = slug || '';
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // keep raw slug if malformed percent-encoding
    }
    const cleanSlug = decoded.trim().toLowerCase();
    if (!cleanSlug) {
      return NextResponse.json({ success: false, error: 'Missing community slug' }, { status: 400 });
    }

    await ensureDatabaseHydrated(env);
    const db = getDatabase();

    const community = (db.communities || []).find(
      (c) =>
        String(c?.slug || '').toLowerCase() === cleanSlug ||
        String(c?.id || '').toLowerCase() === cleanSlug
    );
    if (!community) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
    }

    const appUrl = getVerifiedAppUrl(env);
    const hubSlug = getCommunityHubSlug(community, db.links);
    const botUsername = String(env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot').replace(/^@/, '');

    const verifiedContributions = db.contributions.filter(
      (c) => c.communityId === community.id && c.reviewStatus === 'verified'
    );
    const completedTasks = db.tasks.filter(
      (t) => t.communityId === community.id && t.status === 'completed'
    );
    const openRequests = db.requests
      .filter((r) => r.communityId === community.id && ['open', 'receiving_offers', 'matched'].includes(r.status))
      .slice(0, 6)
      .map((r) => ({
        id: r.id,
        title: r.title,
        priority: r.priority,
        status: r.status,
        createdAt: r.createdAt
      }));
    const activeMembersCount = db.memberships.filter(
      (m) => m.communityId === community.id && m.moderationStatus !== 'suspended' && (!m.status || m.status === 'verified')
    ).length;

    const sevenDaysAgoMs = Date.now() - 7 * 86400000;
    const weeklyVerifiedCount = verifiedContributions.filter((c) => {
      const ts = Date.parse(c.submissionDate || c.createdAt || '');
      return Number.isFinite(ts) && ts >= sevenDaysAgoMs;
    }).length;

    // Privacy-safe contributor leaderboard (only users with public passport or discovery allowed)
    const countByMember = new Map<string, number>();
    const weeklyByMember = new Map<string, number>();
    for (const c of verifiedContributions) {
      countByMember.set(c.memberId, (countByMember.get(c.memberId) || 0) + 1);
      const ts = Date.parse(c.submissionDate || c.createdAt || '');
      if (Number.isFinite(ts) && ts >= sevenDaysAgoMs) {
        weeklyByMember.set(c.memberId, (weeklyByMember.get(c.memberId) || 0) + 1);
      }
    }

    const leaderboard = [...countByMember.entries()]
      .map(([userId, verifiedCount]) => {
        const user = db.users.find((u) => u.id === userId);
        if (!user) return null;
        if (user.privacy && user.privacy.allowDiscovery === false) return null;
        const isPublicPassport = Boolean(user.passport?.isPublic);
        return {
          userId: isPublicPassport ? user.id : null,
          name: user.passport?.displayName || user.name,
          avatar: user.avatar || null,
          verifiedCount,
          weeklyCount: weeklyByMember.get(userId) || 0,
          passportUrl: isPublicPassport ? `/p/${user.id}` : null
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.weeklyCount - a.weeklyCount || b.verifiedCount - a.verifiedCount)
      .slice(0, 8);

    const recentOutcomes = verifiedContributions
      .slice()
      .sort((a, b) => Date.parse(b.submissionDate || '') - Date.parse(a.submissionDate || ''))
      .slice(0, 8)
      .map((c) => {
        const author = db.users.find((u) => u.id === c.memberId);
        const allowAuthor = author && (!author.privacy || author.privacy.allowDiscovery !== false);
        return {
          id: c.id,
          title: c.title,
          date: c.submissionDate,
          contributorName: allowAuthor ? author.passport?.displayName || author.name : 'Community Member',
          proofUrl: `/c/${c.id}`
        };
      });

    const referrals = (db.referrals || []).filter((r) => r.communityId === community.id);
    const referralStats = {
      linksCreated: referrals.length,
      clicks: referrals.reduce((sum, r) => sum + (r.clicksCount || 0), 0),
      conversions: referrals.reduce((sum, r) => sum + (r.conversionsCount || 0), 0)
    };

    return NextResponse.json(
      {
        success: true,
        community: {
          id: community.id,
          name: community.name,
          slug: community.slug || community.id,
          category: community.category,
          description: community.description,
          avatar: community.avatar || null,
          hubUrl: `${appUrl}/l/${hubSlug}`,
          impactUrl: `${appUrl}/impact/${community.slug || community.id}`,
          badgeUrl: `${appUrl}/api/badge/${community.slug || community.id}`,
          telegramConnected: Boolean(community.telegramConfig?.connected),
          telegramGroupTitle: community.telegramConfig?.groupTitle || null,
          telegramBotUrl: `https://t.me/${botUsername}?startapp=${encodeURIComponent(community.id)}`,
          discordConnected: Boolean(community.discordConfig?.connected),
          discordServerName: community.discordConfig?.serverName || null
        },
        metrics: {
          verifiedOutcomes: verifiedContributions.length,
          weeklyVerifiedOutcomes: weeklyVerifiedCount,
          completedTasks: completedTasks.length,
          openRequests: openRequests.length,
          activeMembers: activeMembersCount
        },
        leaderboard,
        recentOutcomes,
        openRequests,
        referralStats
      },
      {
        headers: {
          'Cache-Control': 'public, max-age=120, stale-while-revalidate=300'
        }
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
