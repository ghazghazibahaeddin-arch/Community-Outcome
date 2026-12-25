import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ensureDatabaseHydrated } from '@/lib/db/store';
import { getPublicProjectView } from '@/lib/services/growthEngineService';
import { PublicGrowthArtifactView } from '@/components/PublicGrowthArtifactView';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ projectId: string }> }): Promise<Metadata> {
  await ensureDatabaseHydrated();
  const { projectId } = await params;
  const data = getPublicProjectView(projectId, { trackView: false });
  if (!data) return { title: 'Project Not Found — Community Outcome' };
  return {
    title: `${data.title} — Open Project · Community Outcome`,
    description: (data.summary || data.goal || 'Public Open Project on Community Outcome').slice(0, 160),
    openGraph: { title: data.title, description: (data.summary || data.goal || '').slice(0, 160), type: 'website' }
  };
}

export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  await ensureDatabaseHydrated();
  const { projectId } = await params;
  const data = getPublicProjectView(projectId);
  if (!data) notFound();
  return <PublicGrowthArtifactView kind="project" data={data} />;
}
