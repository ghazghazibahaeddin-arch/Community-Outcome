import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ensureDatabaseHydrated } from '@/lib/db/store';
import { getPublicProofView } from '@/lib/services/growthEngineService';
import { PublicGrowthArtifactView } from '@/components/PublicGrowthArtifactView';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ proofId: string }> }): Promise<Metadata> {
  await ensureDatabaseHydrated();
  const { proofId } = await params;
  const data = getPublicProofView(proofId);
  if (!data) return { title: 'Skill Proof Not Found — Community Outcome' };
  return {
    title: `${data.skillName}: ${data.title} — Skill Proof Card`,
    description: data.explanation.slice(0, 160),
    openGraph: { title: `${data.skillName}: ${data.title}`, description: data.explanation.slice(0, 160), type: 'website' }
  };
}

export default async function ProofPage({ params }: { params: Promise<{ proofId: string }> }) {
  await ensureDatabaseHydrated();
  const { proofId } = await params;
  const data = getPublicProofView(proofId);
  if (!data) notFound();
  return <PublicGrowthArtifactView kind="proof" data={data} />;
}
