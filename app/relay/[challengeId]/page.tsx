import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ensureDatabaseHydrated } from '@/lib/db/store';
import { getPublicRelayView } from '@/lib/services/growthEngineService';
import { PublicGrowthArtifactView } from '@/components/PublicGrowthArtifactView';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ challengeId: string }> }): Promise<Metadata> {
  await ensureDatabaseHydrated();
  const { challengeId } = await params;
  const data = getPublicRelayView(challengeId, { trackView: false });
  if (!data) return { title: 'Challenge Not Found — Community Outcome' };
  return {
    title: `${data.title} — Challenge Relay · Community Outcome`,
    description: data.description.slice(0, 160),
    openGraph: { title: data.title, description: data.description.slice(0, 160), type: 'website' }
  };
}

export default async function RelayPage({ params }: { params: Promise<{ challengeId: string }> }) {
  await ensureDatabaseHydrated();
  const { challengeId } = await params;
  const data = getPublicRelayView(challengeId);
  if (!data) notFound();
  return <PublicGrowthArtifactView kind="relay" data={data} />;
}
