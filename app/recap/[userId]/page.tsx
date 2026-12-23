import React from 'react';
import type { Metadata } from 'next';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { buildPublicWeeklyRecapData, isPassportPubliclyVisible } from '@/lib/services/publicDiscoveryService';
import { RecapPublicClient } from './RecapPublicClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params
}: {
  params: Promise<{ userId: string }>;
}): Promise<Metadata> {
  const { userId } = await params;
  const env = await resolveRuntimeEnvAsync();
  await ensureDatabaseHydrated(env);
  const db = getDatabase();
  const appUrl = getVerifiedAppUrl(env);
  const data = buildPublicWeeklyRecapData(db, userId, appUrl);
  if (!data) {
    return {
      title: 'Weekly Impact Recap — Community OS',
      description: 'This weekly impact recap is private or unavailable.',
      robots: { index: false, follow: false }
    };
  }
  const title = `${data.displayName} — Weekly Impact Recap | Community OS`;
  const description = `Last 7 days: ${data.metrics.verifiedContributions} verified contributions, ${data.metrics.completedTasks} tasks completed, ${data.metrics.checkIns} check-ins, ${data.metrics.badgesEarned} badges earned.`;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: data.shareUrl,
      type: 'article',
      siteName: 'Community OS'
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description
    }
  };
}

export default async function RecapPage({
  params
}: {
  params: Promise<{ userId: string }>;
}) {
  const { userId } = await params;
  const env = await resolveRuntimeEnvAsync();
  await ensureDatabaseHydrated(env);
  const db = getDatabase();
  const appUrl = getVerifiedAppUrl(env);
  const user = (db.users || []).find((u) => u.id === userId);
  const isPublic = user ? isPassportPubliclyVisible(user) && user.privacy?.showRecap !== false : false;
  const initialData = isPublic ? buildPublicWeeklyRecapData(db, userId, appUrl) : null;

  return <RecapPublicClient userId={userId} initialData={initialData} />;
}
