import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ensureDatabaseHydrated } from '@/lib/db/store';
import { getPublicIdeaView } from '@/lib/services/growthEngineService';
import { PublicGrowthArtifactView } from '@/components/PublicGrowthArtifactView';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ ideaId: string }> }): Promise<Metadata> {
  await ensureDatabaseHydrated();
  const { ideaId } = await params;
  const data = getPublicIdeaView(ideaId, { trackView: false });
  if (!data) return { title: 'Idea Not Found — Community Outcome' };
  return {
    title: `${data.title} — Idea Garden · Community Outcome`,
    description: data.body.slice(0, 160),
    openGraph: { title: data.title, description: data.body.slice(0, 160), type: 'website' }
  };
}

export default async function IdeaPage({ params }: { params: Promise<{ ideaId: string }> }) {
  await ensureDatabaseHydrated();
  const { ideaId } = await params;
  const data = getPublicIdeaView(ideaId);
  if (!data) notFound();
  return <PublicGrowthArtifactView kind="idea" data={data} />;
}
