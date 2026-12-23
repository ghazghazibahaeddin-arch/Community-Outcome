import type { Metadata } from 'next';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { buildPublicChallengeSummary } from '@/lib/services/publicDiscoveryService';
import { ChallengePublicClient } from './ChallengePublicClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params
}: {
  params: Promise<{ challengeId: string }>;
}): Promise<Metadata> {
  const { challengeId } = await params;
  const appUrl = getVerifiedAppUrl();
  try {
    await ensureDatabaseHydrated();
  } catch {
    // ignore
  }
  const summary = buildPublicChallengeSummary(getDatabase(), challengeId, appUrl);
  if (!summary) {
    return {
      title: 'Challenge | Community OS',
      description: 'Private or invite-only community challenge on Community OS.',
      robots: { index: false, follow: false }
    };
  }
  const title = `${summary.title} — ${summary.communityName} | Community OS`;
  const description = `${summary.progressPct}% complete (${summary.currentProgress}/${summary.targetCount}) · ${summary.participantCount} participants. ${summary.description.slice(0, 100)}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: `${appUrl}/challenge/${encodeURIComponent(summary.id)}`,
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

export default async function PublicChallengePage({
  params
}: {
  params: Promise<{ challengeId: string }>;
}) {
  const { challengeId } = await params;
  const appUrl = getVerifiedAppUrl();
  try {
    await ensureDatabaseHydrated();
  } catch {
    // ignore
  }
  const summary = buildPublicChallengeSummary(getDatabase(), challengeId, appUrl);
  return <ChallengePublicClient challengeId={challengeId} initialData={summary} />;
}
