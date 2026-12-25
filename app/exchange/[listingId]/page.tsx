import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ensureDatabaseHydrated } from '@/lib/db/store';
import { getPublicExchangeView } from '@/lib/services/growthEngineService';
import { PublicGrowthArtifactView } from '@/components/PublicGrowthArtifactView';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ listingId: string }> }): Promise<Metadata> {
  await ensureDatabaseHydrated();
  const { listingId } = await params;
  const data = getPublicExchangeView(listingId, { trackView: false });
  if (!data) return { title: 'Skill Exchange Not Found — Community Outcome' };
  return {
    title: `${data.title} — Skill Exchange · Community Outcome`,
    description: data.description.slice(0, 160),
    openGraph: { title: data.title, description: data.description.slice(0, 160), type: 'website' }
  };
}

export default async function ExchangePage({ params }: { params: Promise<{ listingId: string }> }) {
  await ensureDatabaseHydrated();
  const { listingId } = await params;
  const data = getPublicExchangeView(listingId);
  if (!data) notFound();
  return <PublicGrowthArtifactView kind="exchange" data={data} />;
}
