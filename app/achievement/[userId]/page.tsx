import React from 'react';
import type { Metadata } from 'next';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { buildPublicAchievementData, isPassportPubliclyVisible } from '@/lib/services/publicDiscoveryService';
import { AchievementPublicClient } from './AchievementPublicClient';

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
  const botUsername = (env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot').replace(/^@/, '');
  const data = buildPublicAchievementData(db, userId, appUrl, { botUsername });
  if (!data) {
    return {
      title: 'Achievement Card — Community OS',
      description: 'This member achievement card is private or unavailable.',
      robots: { index: false, follow: false }
    };
  }
  const title = `${data.displayName} — Verified Achievement Card | Community OS`;
  const description = `${data.verifiedContributionsCount} verified contributions, ${data.completedTasksCount} completed tasks, ${data.acceptedOffersHelpedCount} accepted offers, and ${data.earnedBadges.length} earned badges.`;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: data.shareUrl,
      type: 'profile',
      siteName: 'Community OS'
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description
    }
  };
}

export default async function AchievementPage({
  params
}: {
  params: Promise<{ userId: string }>;
}) {
  const { userId } = await params;
  const env = await resolveRuntimeEnvAsync();
  await ensureDatabaseHydrated(env);
  const db = getDatabase();
  const appUrl = getVerifiedAppUrl(env);
  const botUsername = (env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot').replace(/^@/, '');
  const user = (db.users || []).find((u) => u.id === userId);
  const isPublic = user ? isPassportPubliclyVisible(user) : false;
  const initialData = isPublic ? buildPublicAchievementData(db, userId, appUrl, { botUsername }) : null;

  return <AchievementPublicClient userId={userId} initialData={initialData} />;
}
