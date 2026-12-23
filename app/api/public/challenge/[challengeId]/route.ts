import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, getDatabase } from '@/lib/db/store';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { buildPublicChallengeSummary } from '@/lib/services/publicDiscoveryService';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ challengeId: string }>; env?: any }
) {
  const env = await resolveRuntimeEnvAsync(context?.env);
  try {
    await ensureDatabaseHydrated(env);
    const { challengeId } = await context.params;
    const db = getDatabase();
    const appUrl = getVerifiedAppUrl(env);
    const botUsername = (env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot').replace(/^@/, '');

    const rawChallenge = (db.communityChallenges || []).find((c) => c.id === challengeId);
    if (!rawChallenge) {
      return NextResponse.json({ success: false, error: 'Challenge not found' }, { status: 404 });
    }

    const summary = buildPublicChallengeSummary(db, challengeId, appUrl, botUsername);
    if (!summary) {
      return NextResponse.json(
        {
          success: false,
          private: true,
          error: 'This challenge belongs to an invite-only community and is not publicly listed.'
        },
        { status: 403 }
      );
    }

    return NextResponse.json(
      { success: true, data: summary },
      { headers: { 'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60' } }
    );
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message || 'Failed to load public challenge' }, { status: 500 });
  }
}
