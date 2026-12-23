import type { Metadata } from 'next';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { buildPublicCommunitySummary } from '@/lib/services/publicDiscoveryService';
import { CommunityPublicClient } from './CommunityPublicClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const appUrl = getVerifiedAppUrl();
  try {
    await ensureDatabaseHydrated();
  } catch {
    // ignore hydration errors during metadata
  }
  const summary = buildPublicCommunitySummary(getDatabase(), slug, appUrl);
  if (!summary) {
    return {
      title: 'Community | Community OS',
      description: 'Private or invite-only community on Community OS.',
      robots: { index: false, follow: false }
    };
  }
  const title = `${summary.name} — Community OS`;
  const description =
    summary.description?.slice(0, 150) ||
    `${summary.memberCount} verified members · ${summary.verifiedOutcomesCount} verified outcomes on Community OS.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `${appUrl}/community/${encodeURIComponent(summary.slug)}`,
      type: 'website',
      siteName: 'Community OS'
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description
    }
  };
}

export default async function PublicCommunityPage({
  params
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const appUrl = getVerifiedAppUrl();
  try {
    await ensureDatabaseHydrated();
  } catch {
    // ignore
  }
  const summary = buildPublicCommunitySummary(getDatabase(), slug, appUrl);
  return <CommunityPublicClient slug={slug} initialData={summary} />;
}
