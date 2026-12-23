import type { Metadata } from 'next';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getPublicContributionMeta } from '@/lib/services/publicDiscoveryService';

export async function generateMetadata({
  params
}: {
  params: Promise<{ contributionId: string }>;
}): Promise<Metadata> {
  const { contributionId } = await params;
  const appUrl = getVerifiedAppUrl();
  try {
    await ensureDatabaseHydrated();
  } catch {
    // ignore hydration failures in metadata
  }
  const meta = getPublicContributionMeta(getDatabase(), contributionId);
  const title = meta?.title || 'Verified Contribution | Community OS';
  const description = meta?.description || 'Peer-reviewed verified contribution on Community OS.';
  const url = `${appUrl}/c/${encodeURIComponent(contributionId)}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url,
      type: 'article',
      siteName: 'Community OS'
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description
    },
    robots: meta?.isPublic === false ? { index: false, follow: false } : undefined
  };
}

export default function PublicContributionLayout({ children }: { children: React.ReactNode }) {
  return children;
}
