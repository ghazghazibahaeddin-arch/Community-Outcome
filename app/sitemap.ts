import type { MetadataRoute } from 'next';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { dbOperations, ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = getVerifiedAppUrl();
  const now = new Date();

  try {
    await ensureDatabaseHydrated();
  } catch (err) {
    console.warn('[sitemap] Database hydration warning:', err);
  }

  const db = getDatabase();

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, lastModified: now, changeFrequency: 'daily', priority: 1.0 },
    { url: `${baseUrl}/discover`, lastModified: now, changeFrequency: 'daily', priority: 0.95 },
    { url: `${baseUrl}/auth/login`, lastModified: now, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${baseUrl}/auth/signup`, lastModified: now, changeFrequency: 'monthly', priority: 0.7 },
    { url: `${baseUrl}/privacy`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${baseUrl}/terms`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${baseUrl}/support`, lastModified: now, changeFrequency: 'monthly', priority: 0.6 }
  ];

  const publicLinkRoutes: MetadataRoute.Sitemap = (db.links || [])
    .filter((l) => !l.isRevoked && l.audience === 'public')
    .slice(0, 50)
    .map((l) => ({
      url: `${baseUrl}/l/${encodeURIComponent(l.slug)}`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.8
    }));

  const publicPassportRoutes: MetadataRoute.Sitemap = dbOperations
    .getUsers()
    .filter((u) => u.passport?.isPublic && u.privacy?.allowDiscovery !== false)
    .slice(0, 50)
    .map((u) => ({
      url: `${baseUrl}/p/${encodeURIComponent(u.id)}`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.6
    }));

  const publicCommunityRoutes: MetadataRoute.Sitemap = (db.communities || [])
    .filter((c) => !c.settings?.requireInviteCode && Boolean(c.slug))
    .slice(0, 50)
    .map((c) => ({
      url: `${baseUrl}/community/${encodeURIComponent(c.slug)}`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.9
    }));

  const publicCommIds = new Set(
    (db.communities || []).filter((c) => !c.settings?.requireInviteCode).map((c) => c.id)
  );
  const publicChallengeRoutes: MetadataRoute.Sitemap = (db.communityChallenges || [])
    .filter((ch) => ch.status === 'active' && publicCommIds.has(ch.communityId))
    .slice(0, 50)
    .map((ch) => ({
      url: `${baseUrl}/challenge/${encodeURIComponent(ch.id)}`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.8
    }));

  const publicRoomRoutes: MetadataRoute.Sitemap = (db.openRooms || [])
    .filter((r) => r.scope === 'public')
    .slice(0, 50)
    .map((r) => ({
      url: `${baseUrl}/room/${encodeURIComponent(r.id)}`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.85
    }));

  const publicProjectRoutes: MetadataRoute.Sitemap = (db.openProjects || [])
    .filter((p) => p.scope === 'public')
    .slice(0, 50)
    .map((p) => ({
      url: `${baseUrl}/project/${encodeURIComponent(p.id)}`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.8
    }));

  const publicRelayRoutes: MetadataRoute.Sitemap = (db.relayChallenges || [])
    .filter((c) => c.scope === 'public')
    .slice(0, 50)
    .map((c) => ({
      url: `${baseUrl}/relay/${encodeURIComponent(c.id)}`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.8
    }));

  const publicExchangeRoutes: MetadataRoute.Sitemap = (db.skillExchangeListings || [])
    .filter((l) => l.scope === 'public' && l.status === 'open')
    .slice(0, 50)
    .map((l) => ({
      url: `${baseUrl}/exchange/${encodeURIComponent(l.id)}`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.7
    }));

  const publicFeedbackRoutes: MetadataRoute.Sitemap = (db.feedbackRequests || [])
    .filter((f) => f.scope === 'public' && f.status === 'open')
    .slice(0, 50)
    .map((f) => ({
      url: `${baseUrl}/feedback/${encodeURIComponent(f.id)}`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.7
    }));

  const publicIdeaRoutes: MetadataRoute.Sitemap = (db.ideaEntries || [])
    .filter((i) => i.scope === 'public')
    .slice(0, 50)
    .map((i) => ({
      url: `${baseUrl}/idea/${encodeURIComponent(i.id)}`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.75
    }));

  const publicProofRoutes: MetadataRoute.Sitemap = (db.skillProofs || [])
    .filter((sp) => sp.isPublic)
    .slice(0, 50)
    .map((sp) => ({
      url: `${baseUrl}/proof/${encodeURIComponent(sp.id)}`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.75
    }));

  return [
    ...staticRoutes,
    ...publicCommunityRoutes,
    ...publicChallengeRoutes,
    ...publicRoomRoutes,
    ...publicProjectRoutes,
    ...publicRelayRoutes,
    ...publicExchangeRoutes,
    ...publicFeedbackRoutes,
    ...publicIdeaRoutes,
    ...publicProofRoutes,
    ...publicLinkRoutes,
    ...publicPassportRoutes
  ];
}
