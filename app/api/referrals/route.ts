import { NextRequest, NextResponse } from 'next/server';
import { createOrGetReferral, trackReferralEvent } from '@/lib/services/subscriptionService';
import { ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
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
    const code = url.searchParams.get('code');

    if (!code) {
      return NextResponse.json({ success: false, error: 'Missing referral code' }, { status: 400 });
    }

    await ensureDatabaseHydrated(env);
    const result = trackReferralEvent(code, 'click');
    if (!result.success || !result.referral) {
      return NextResponse.json({ success: false, error: 'Referral code not found' }, { status: 404 });
    }
    await persistDatabaseNow(env);

    const appUrl = getVerifiedAppUrl(env);
    const ref = result.referral;

    // Generate redirect target URL based on target type
    let targetPath = `/?ref=${code}&communityId=${ref.communityId}`;
    if (ref.targetType === 'request' && ref.targetId) {
      targetPath = `/?ref=${code}&communityId=${ref.communityId}&tab=requests&requestId=${ref.targetId}`;
    } else if (ref.targetType === 'task' && ref.targetId) {
      targetPath = `/?ref=${code}&communityId=${ref.communityId}&tab=tasks&taskId=${ref.targetId}`;
    } else if (ref.targetType === 'passport' && ref.targetId) {
      targetPath = `/p/${ref.targetId}?ref=${code}`;
    }

    if (url.searchParams.get('redirect') === '1') {
      return NextResponse.redirect(`${appUrl}${targetPath}`);
    }

    return NextResponse.json({
      success: true,
      referral: ref,
      targetUrl: `${appUrl}${targetPath}`
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

/**
 * POST /api/referrals
 * Generates or retrieves a shareable viral invitation / referral link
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

    const parsedBody = await safeParseJsonBody<{ communityId?: string; targetType?: 'passport' | 'community' | 'request' | 'task'; targetId?: string }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const body = parsedBody.data;
    const { communityId, targetId } = body;
    const targetType: 'passport' | 'community' | 'request' | 'task' =
      body.targetType && ['passport', 'community', 'request', 'task'].includes(body.targetType)
        ? body.targetType
        : 'community';

    if (!communityId) {
      return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
    }

    const db = getDatabase();
    const targetComm = db.communities.find((c) => c.id === communityId);
    if (!targetComm) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
    }
    const isAuthorizedMember =
      authUser.platformRole === 'platform_admin' ||
      targetComm.ownerId === authUser.id ||
      db.memberships.some(
        (m) =>
          m.communityId === communityId &&
          m.userId === authUser.id &&
          m.moderationStatus !== 'suspended' &&
          m.status !== 'removed' &&
          m.status !== 'left' &&
          m.status !== 'suspended'
      );
    if (!isAuthorizedMember) {
      return NextResponse.json(
        { success: false, error: 'Active membership in this community is required to create referral links.' },
        { status: 403 }
      );
    }

    const referral = createOrGetReferral({
      communityId,
      referrerUserId: authUser.id,
      targetType,
      targetId
    });
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json({ success: false, error: 'Database persistence failed' }, { status: 503 });
    }

    const appUrl = getVerifiedAppUrl(env);
    let shareUrl = `${appUrl}/?ref=${referral.referralCode}&communityId=${communityId}`;
    if (targetType === 'request' && targetId) {
      shareUrl = `${appUrl}/?ref=${referral.referralCode}&communityId=${communityId}&tab=requests&requestId=${targetId}`;
    } else if (targetType === 'task' && targetId) {
      shareUrl = `${appUrl}/?ref=${referral.referralCode}&communityId=${communityId}&tab=tasks&taskId=${targetId}`;
    } else if (targetType === 'passport' && targetId) {
      shareUrl = `${appUrl}/p/${targetId}?ref=${referral.referralCode}`;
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
