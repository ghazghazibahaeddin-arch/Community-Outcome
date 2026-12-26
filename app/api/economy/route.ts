// Community OS — Authenticated Personal Economy, Credits, Storage & Referral Rewards API
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';
import { safeParseJsonBody } from '@/lib/services/validation';
import { checkRateLimitAsync } from '@/lib/services/rateLimit';
import {
  checkFeatureAccess,
  checkPersonalQuota,
  deletePersonalFileMeta,
  getPersonalEconomySnapshot,
  grantCredits,
  previewPaidPersonalOperation,
  recordPersonalUsage,
  registerPersonalFileMeta,
  runPaidPersonalOperation,
  updateCreditPricingConfig,
  updatePersonalLimitsConfig
} from '@/lib/services/personalEconomyService';
import type { CreditPricingTier, PaidPersonalOperationKey, PersonalLimitsConfig } from '@/lib/types';

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  await ensureDatabaseHydrated(env);
  const authUser = await getAuthenticatedUserFromRequest(req);
  if (!authUser) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }
  const snapshot = getPersonalEconomySnapshot(authUser.id);
  return NextResponse.json({ success: true, economy: snapshot });
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const csrf = verifyCsrfProtection(req);
  if (!csrf.valid) {
    return NextResponse.json({ success: false, error: csrf.reason || 'CSRF check failed' }, { status: 403 });
  }
  await ensureDatabaseHydrated(env);
  const authUser = await getAuthenticatedUserFromRequest(req);
  if (!authUser) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }

  // Per-account safety limit against automated abuse
  const rl = await checkRateLimitAsync({ key: `economy_post:${authUser.id}`, limit: 60, windowMs: 60_000 }, env);
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many requests. Please slow down.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
  }

  const parsed = await safeParseJsonBody<{ action?: string; [key: string]: any }>(req);
  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }
  const body = parsed.data;
  const action = String(body.action || '').trim();

  // Read-only preview & entitlement checks — strictly 0 Credits deducted, no DB mutation needed
  if (action === 'preview_operation') {
    const operation = String(body.operation || '').trim() as PaidPersonalOperationKey;
    const validOps = new Set(['project_deep_analytics', 'skill_proof_readiness_audit', 'weekly_story_full_export']);
    if (!validOps.has(operation)) {
      return NextResponse.json({ success: false, error: 'Unknown paid operation.' }, { status: 400 });
    }
    const preview = previewPaidPersonalOperation(authUser.id, operation);
    return NextResponse.json({ success: true, preview });
  }

  if (action === 'check_feature_access') {
    const featureKey = String(body.featureKey || '').trim();
    if (!featureKey) {
      return NextResponse.json({ success: false, error: 'featureKey is required.' }, { status: 400 });
    }
    const access = checkFeatureAccess(authUser.id, featureKey);
    return NextResponse.json({ success: true, access });
  }

  let payload: Record<string, any> = { success: true };
  let status = 200;

  if (action === 'run_operation') {
    const operation = String(body.operation || '').trim() as PaidPersonalOperationKey;
    const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim().slice(0, 120) : undefined;
    // Never accept client-provided cost, tier, entitlement, or userId; always derived on server
    const res = runPaidPersonalOperation(authUser.id, operation, { idempotencyKey });
    if (!res.ok) {
      status = res.status;
      payload = { success: false, error: res.error, code: res.code, wallet: res.wallet };
    } else {
      payload = { success: true, ...res };
    }
  } else if (action === 'claim_weekly_story') {
    const q = checkPersonalQuota(authUser.id, 'weekly_story_weekly');
    if (!q.ok) {
      status = 429;
      payload = { success: false, error: q.error, code: q.code, summary: q.summary };
    } else {
      const entry = recordPersonalUsage(authUser.id, 'weekly_story_weekly', {
        idempotencyKey: typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim().slice(0, 120) : undefined
      });
      payload = { success: true, entry, economy: getPersonalEconomySnapshot(authUser.id) };
    }
  } else if (action === 'register_file') {
    const res = registerPersonalFileMeta(authUser.id, {
      fileName: String(body.fileName || ''),
      mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
      sizeBytes: Number(body.sizeBytes),
      url: typeof body.url === 'string' ? body.url : undefined,
      projectId: typeof body.projectId === 'string' ? body.projectId : undefined,
      kind: body.kind === 'external_link' ? 'external_link' : body.kind === 'uploaded_file' ? 'uploaded_file' : undefined
    });
    if (!res.ok) {
      status = res.status;
      payload = { success: false, error: res.error, code: res.code };
    } else {
      payload = { success: true, file: res.file, storage: res.storage };
    }
  } else if (action === 'delete_file') {
    const fileId = String(body.fileId || '').trim();
    const res = deletePersonalFileMeta(authUser.id, fileId);
    if (!res.ok) {
      status = 404;
      payload = { success: false, error: res.error };
    } else {
      payload = { success: true, storage: res.storage };
    }
  } else if (action === 'admin_update_limits') {
    if (authUser.platformRole !== 'platform_admin') {
      return NextResponse.json({ success: false, error: 'Platform administrator access required' }, { status: 403 });
    }
    const patch = (body.limits || {}) as Partial<Omit<PersonalLimitsConfig, 'id' | 'updatedAt' | 'updatedBy'>>;
    const res = updatePersonalLimitsConfig(authUser.id, patch);
    if (!res.ok) {
      status = 403;
      payload = { success: false, error: res.error };
    } else {
      payload = { success: true, limits: res.config, economy: getPersonalEconomySnapshot(authUser.id) };
    }
  } else if (action === 'admin_update_credit_pricing') {
    if (authUser.platformRole !== 'platform_admin') {
      return NextResponse.json({ success: false, error: 'Platform administrator access required' }, { status: 403 });
    }
    const patch = (body.pricing || {}) as {
      tiers?: Partial<Record<CreditPricingTier, number>>;
      operations?: Partial<Record<PaidPersonalOperationKey, CreditPricingTier>>;
      boostDailySpendLimit?: number;
      referralRewardCredits?: number;
      referralRewardBoostDays?: number;
      referralCooldownDays?: number;
      qualifiedReferralsRequired?: number;
    };
    const res = updateCreditPricingConfig(authUser.id, patch);
    if (!res.ok) {
      status = 403;
      payload = { success: false, error: res.error };
    } else {
      payload = { success: true, creditPricing: res.config, economy: getPersonalEconomySnapshot(authUser.id) };
    }
  } else if (action === 'admin_grant_credits') {
    if (authUser.platformRole !== 'platform_admin') {
      return NextResponse.json({ success: false, error: 'Platform administrator access required' }, { status: 403 });
    }
    const targetUserId = String(body.userId || '').trim();
    const amount = Number(body.amount);
    const idempotencyKey =
      typeof body.idempotencyKey === 'string' && body.idempotencyKey.trim()
        ? body.idempotencyKey.trim().slice(0, 120)
        : `admin_grant:${authUser.id}:${targetUserId}:${Date.now()}`;
    const res = grantCredits({
      userId: targetUserId,
      amount,
      source: 'admin_grant',
      relatedAction: typeof body.reason === 'string' ? body.reason.slice(0, 140) : 'Admin credit adjustment',
      idempotencyKey,
      expiresAt: typeof body.expiresAt === 'string' && body.expiresAt.trim() ? body.expiresAt.trim() : undefined,
      isPromo: Boolean(body.isPromo)
    });
    if (!res.ok) {
      status = res.code === 'idempotency_conflict' ? 409 : 400;
      payload = { success: false, code: res.code, error: res.error };
    } else {
      payload = { success: true, transaction: res.transaction, duplicate: res.duplicate };
    }
  } else {
    return NextResponse.json({ success: false, error: `Unsupported economy action: ${action}` }, { status: 400 });
  }

  if (status < 400) {
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Failed to persist economy changes.' },
        { status: 503 }
      );
    }
  }
  return NextResponse.json(payload, { status });
}
