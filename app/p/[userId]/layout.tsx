import type { Metadata } from 'next';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { getPublicPassportMeta } from '@/lib/services/publicDiscoveryService';

export async function generateMetadata({
  params
}: {
  params: Promise<{ userId: string }>;
}): Promise<Metadata> {
  const { userId } = await params;
  const appUrl = getVerifiedAppUrl();
  try {
    await ensureDatabaseHydrated();
  } catch {
    // ignore hydration failures in metadata
  }
  const meta = getPublicPassportMeta(getDatabase(), userId);
  const title = meta?.title || 'Member Passport | Community OS';
  const description = meta?.description || 'Verified member contributions and outcomes on Community OS.';
  const url = `${appUrl}/p/${encodeURIComponent(userId)}`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url,
      type: 'profile',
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

export default function PublicPassportLayout({ children }: { children: React.ReactNode }) {
  return children;
}
