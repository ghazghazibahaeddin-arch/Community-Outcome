import { NextRequest, NextResponse } from 'next/server';
import { createOrGetReferral, trackReferralEvent } from '@/lib/services/subscriptionService';
import { ensureDatabaseHydrated, getDatabase, isMembershipActive, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { getVerifiedAppUrl, verifyCsrfProtection } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { safeParseJsonBody } from '@/lib/services/validation';

/**
 * GET /api/referrals?code=ref_xxx
 * Resolves referral code and records a click event
 */
export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const url = new URL(req.url);
    const mine = url.searchParams.get('mine');
    await ensureDatabaseHydrated(env);

    if (mine === '1') {
      const authUser = await getAuthenticatedUserFromRequest(req, env);
      if (!authUser) {
        return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
      }
      const db = getDatabase();
      const myRefs = (db.referrals || []).filter((r) => r.referrerUserId === authUser.id);
      const totalClicks = myRefs.reduce((sum, r) => sum + (r.clicksCount || 0), 0);
      const totalConversions = myRefs.reduce((sum, r) => sum + (r.conversionsCount || 0), 0);
      return NextResponse.json({
        success: true,
        referrals: myRefs,
        stats: { totalLinks: myRefs.length, totalClicks, totalConversions }
      });
    }

    const code = url.searchParams.get('code');

    if (!code) {
      return NextResponse.json({ success: false, error: 'Missing referral code' }, { status: 400 });
    }

    const result = trackReferralEvent(code, 'click');
    if (!result.success || !result.referral) {
      return NextResponse.json({ success: false, error: 'Referral code not found' }, { status: 404 });
    }
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json({ success: false, error: 'Database persistence failed' }, { status: 503 });
    }

    const appUrl = getVerifiedAppUrl(env);
    const ref = result.referral;

    let targetPath = `/?ref=${encodeURIComponent(code)}`;
    if (ref.targetType === 'platform') {
      targetPath = `/auth/signup?ref=${encodeURIComponent(code)}`;
    } else if (ref.targetType === 'challenge' && ref.targetId) {
      targetPath = `/challenge/${encodeURIComponent(ref.targetId)}?ref=${encodeURIComponent(code)}`;
    } else if (ref.targetType === 'request' && ref.targetId) {
      targetPath = `/?ref=${encodeURIComponent(code)}&communityId=${encodeURIComponent(ref.communityId)}&tab=requests&requestId=${encodeURIComponent(ref.targetId)}`;
    } else if (ref.targetType === 'task' && ref.targetId) {
      targetPath = `/?ref=${encodeURIComponent(code)}&communityId=${encodeURIComponent(ref.communityId)}&tab=tasks&taskId=${encodeURIComponent(ref.targetId)}`;
    } else if (ref.targetType === 'passport' && ref.targetId) {
      targetPath = `/p/${encodeURIComponent(ref.targetId)}?ref=${encodeURIComponent(code)}`;
    } else if (ref.communityId && ref.communityId !== 'platform') {
      targetPath = `/?ref=${encodeURIComponent(code)}&communityId=${encodeURIComponent(ref.communityId)}`;
    }

    if (url.searchParams.get('redirect') === '1') {
      return NextResponse.redirect(`${appUrl}${targetPath}`);
    }

    const publicReferral = {
      referralCode: ref.referralCode,
      targetType: ref.targetType,
      targetId: ref.targetId,
      communityId: ref.communityId,
      clicksCount: ref.clicksCount,
      conversionsCount: ref.conversionsCount
    };

    return NextResponse.json({
      success: true,
      referral: publicReferral,
      targetUrl: `${appUrl}${targetPath}`
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

/**
 * POST /api/referrals
 * Generates or retrieves a shareable viral invitation / referral link.
 * Platform, passport, and public challenge referrals are free even with 0 communities.
 */
export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const parsedBody = await safeParseJsonBody<{
      communityId?: string;
      targetType?: 'platform' | 'challenge' | 'passport' | 'community' | 'request' | 'task';
      targetId?: string;
    }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const body = parsedBody.data;
    const validTargets = ['platform', 'challenge', 'passport', 'community', 'request', 'task'] as const;
    const targetType =
      body.targetType && (validTargets as readonly string[]).includes(body.targetType)
        ? body.targetType
        : body.communityId
          ? 'community'
          : 'platform';

    const db = getDatabase();
    let effectiveCommId = String(body.communityId || '').trim();
    const effectiveTargetId =
      targetType === 'passport' ? String(body.targetId || authUser.id).trim() : body.targetId ? String(body.targetId).trim() : undefined;

    if (targetType === 'community' || targetType === 'request' || targetType === 'task') {
      if (!effectiveCommId) {
        return NextResponse.json({ success: false, error: 'communityId is required for community-scoped referrals' }, { status: 400 });
      }
      const targetComm = db.communities.find((c) => c.id === effectiveCommId);
      if (!targetComm) {
        return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
      }
      const isAuthorizedMember =
        authUser.platformRole === 'platform_admin' ||
        targetComm.ownerId === authUser.id ||
        db.memberships.some(
          (m) => m.communityId === effectiveCommId && m.userId === authUser.id && isMembershipActive(m)
        );
      if (!isAuthorizedMember) {
        return NextResponse.json(
          { success: false, error: 'Active membership in this community is required to create referral links.' },
          { status: 403 }
        );
      }
    } else if (targetType === 'challenge') {
      const challenge = (db.communityChallenges || []).find((ch) => ch.id === effectiveTargetId);
      if (!challenge) {
        return NextResponse.json({ success: false, error: 'Challenge not found' }, { status: 404 });
      }
      effectiveCommId = challenge.communityId;
    } else {
      effectiveCommId = 'platform';
    }

    const referral = createOrGetReferral({
      communityId: effectiveCommId,
      referrerUserId: authUser.id,
      targetType,
      targetId: effectiveTargetId
    });
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json({ success: false, error: 'Database persistence failed' }, { status: 503 });
    }

    const appUrl = getVerifiedAppUrl(env);
    let shareUrl = `${appUrl}/auth/signup?ref=${encodeURIComponent(referral.referralCode)}`;
    if (targetType === 'challenge' && effectiveTargetId) {
      shareUrl = `${appUrl}/challenge/${encodeURIComponent(effectiveTargetId)}?ref=${encodeURIComponent(referral.referralCode)}`;
    } else if (targetType === 'request' && effectiveTargetId) {
      shareUrl = `${appUrl}/?ref=${encodeURIComponent(referral.referralCode)}&communityId=${encodeURIComponent(effectiveCommId)}&tab=requests&requestId=${encodeURIComponent(effectiveTargetId)}`;
    } else if (targetType === 'task' && effectiveTargetId) {
      shareUrl = `${appUrl}/?ref=${encodeURIComponent(referral.referralCode)}&communityId=${encodeURIComponent(effectiveCommId)}&tab=tasks&taskId=${encodeURIComponent(effectiveTargetId)}`;
    } else if (targetType === 'passport' && effectiveTargetId) {
      shareUrl = `${appUrl}/p/${encodeURIComponent(effectiveTargetId)}?ref=${encodeURIComponent(referral.referralCode)}`;
    } else if (targetType === 'community') {
      const comm = db.communities.find((c) => c.id === effectiveCommId);
      shareUrl = comm?.slug
        ? `${appUrl}/community/${encodeURIComponent(comm.slug)}?ref=${encodeURIComponent(referral.referralCode)}`
        : `${appUrl}/?ref=${encodeURIComponent(referral.referralCode)}&communityId=${encodeURIComponent(effectiveCommId)}`;
    }

    return NextResponse.json({
      success: true,
      referral,
      shareUrl
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
