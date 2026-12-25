import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ensureDatabaseHydrated } from '@/lib/db/store';
import { getPublicFeedbackView } from '@/lib/services/growthEngineService';
import { PublicGrowthArtifactView } from '@/components/PublicGrowthArtifactView';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ requestId: string }> }): Promise<Metadata> {
  await ensureDatabaseHydrated();
  const { requestId } = await params;
  const data = getPublicFeedbackView(requestId, { trackView: false });
  if (!data) return { title: 'Feedback Link Not Found — Community Outcome' };
  return {
    title: `${data.title} — Feedback Request · Community Outcome`,
    description: data.question.slice(0, 160),
    openGraph: { title: data.title, description: data.question.slice(0, 160), type: 'website' }
  };
}

export default async function FeedbackPage({ params }: { params: Promise<{ requestId: string }> }) {
  await ensureDatabaseHydrated();
  const { requestId } = await params;
  const data = getPublicFeedbackView(requestId);
  if (!data) notFound();
  return <PublicGrowthArtifactView kind="feedback" data={data} />;
}
