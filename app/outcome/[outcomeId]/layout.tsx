import type { Metadata } from 'next';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getPublicOutcomeMeta } from '@/lib/services/publicDiscoveryService';

export async function generateMetadata({
  params
}: {
  params: Promise<{ outcomeId: string }>;
}): Promise<Metadata> {
  const { outcomeId } = await params;
  const appUrl = getVerifiedAppUrl();
  try {
    await ensureDatabaseHydrated();
  } catch {
    // ignore hydration failures in metadata
  }
  const meta = getPublicOutcomeMeta(getDatabase(), outcomeId);
  const title = meta?.title || 'Verified Outcome | Community OS';
  const description = meta?.description || 'Verified community outcome certificate on Community OS.';
  const url = `${appUrl}/outcome/${encodeURIComponent(outcomeId)}`;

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

export default function PublicOutcomeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
