// Community Outcome — Pro Studio Advanced Workflows API Route
import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';
import { safeParseJsonBody } from '@/lib/services/validation';
import {
  createDisputeSlaCase,
  deleteMatchingRule,
  exportAuditCompliance,
  exportTrustGraph,
  getProStudioSnapshot,
  runMatchingPreview,
  saveMatchingRule,
  toggleMatchingRule,
  updateDisputeSlaCase
} from '@/lib/services/proStudioService';

function jsonNoStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' }
  });
}

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  await ensureDatabaseHydrated(env);
  const authUser = await getAuthenticatedUserFromRequest(req, env);
  if (!authUser) {
    return jsonNoStore({ success: false, error: 'Authentication required' }, 401);
  }
  const communityId = String(req.nextUrl.searchParams.get('communityId') || '').trim();
  if (!communityId) {
    return jsonNoStore({ success: false, error: 'communityId is required' }, 400);
  }
  const snap = getProStudioSnapshot(authUser.id, communityId, authUser.platformRole === 'platform_admin');
  if (!snap.ok) {
    return jsonNoStore({ success: false, error: snap.error }, snap.status);
  }
  return jsonNoStore({ success: true, data: snap });
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const csrf = verifyCsrfProtection(req, env);
  if (!csrf.valid) {
    return jsonNoStore({ success: false, error: csrf.reason || 'CSRF check failed' }, 403);
  }
  await ensureDatabaseHydrated(env);
  const authUser = await getAuthenticatedUserFromRequest(req, env);
  if (!authUser) {
    return jsonNoStore({ success: false, error: 'Authentication required' }, 401);
  }
  const parsed = await safeParseJsonBody<{ action?: string; communityId?: string; payload?: any }>(req);
  if (!parsed.ok) {
    return jsonNoStore({ success: false, error: parsed.error }, 400);
  }
  const action = String(parsed.data.action || '').trim();
  const communityId = String(parsed.data.communityId || '').trim();
  const payload = parsed.data.payload || {};
  if (!communityId) {
    return jsonNoStore({ success: false, error: 'communityId is required' }, 400);
  }
  const isAdmin = authUser.platformRole === 'platform_admin';

  let result: any = null;
  let status = 200;
  let shouldPersist = true;

  switch (action) {
    case 'save_matching_rule': {
      const r = saveMatchingRule(authUser.id, communityId, payload, isAdmin);
      if (!r.ok) return jsonNoStore({ success: false, error: r.error, ...( 'code' in r && r.code ? { code: r.code } : {}) }, r.status);
      result = r.rule;
      status = payload.id ? 200 : 201;
      break;
    }
    case 'toggle_matching_rule': {
      const r = toggleMatchingRule(authUser.id, communityId, String(payload.ruleId || ''), Boolean(payload.active), isAdmin);
      if (!r.ok) return jsonNoStore({ success: false, error: r.error, ...( 'code' in r && r.code ? { code: r.code } : {}) }, r.status);
      result = r.rule;
      break;
    }
    case 'delete_matching_rule': {
      const r = deleteMatchingRule(authUser.id, communityId, String(payload.ruleId || ''), isAdmin);
      if (!r.ok) return jsonNoStore({ success: false, error: r.error, ...( 'code' in r && r.code ? { code: r.code } : {}) }, r.status);
      result = r;
      break;
    }
    case 'run_matching_preview': {
      shouldPersist = false;
      const r = runMatchingPreview(authUser.id, communityId, payload.ruleId ? String(payload.ruleId) : undefined, isAdmin);
      if (!r.ok) return jsonNoStore({ success: false, error: r.error }, r.status);
      result = r;
      break;
    }
    case 'create_sla_case': {
      const r = createDisputeSlaCase(authUser.id, communityId, payload, isAdmin);
      if (!r.ok) return jsonNoStore({ success: false, error: r.error, ...( 'code' in r && r.code ? { code: r.code } : {}) }, r.status);
      result = r.item;
      status = 201;
      break;
    }
    case 'update_sla_case': {
      const r = updateDisputeSlaCase(authUser.id, communityId, String(payload.itemId || ''), payload, isAdmin);
      if (!r.ok) return jsonNoStore({ success: false, error: r.error, ...( 'code' in r && r.code ? { code: r.code } : {}) }, r.status);
      result = r.item;
      break;
    }
    case 'export_trustgraph': {
      const format = payload.format === 'csv' ? 'csv' : 'json';
      const r = exportTrustGraph(authUser.id, communityId, format, isAdmin);
      if (!r.ok) return jsonNoStore({ success: false, error: r.error, ...( 'code' in r && r.code ? { code: r.code } : {}) }, r.status);
      result = r;
      break;
    }
    case 'export_audit_compliance': {
      const r = exportAuditCompliance(
        authUser.id,
        communityId,
        {
          format: payload.format === 'csv' ? 'csv' : 'json',
          fromDate: payload.fromDate,
          toDate: payload.toDate,
          actionFilter: payload.actionFilter,
          actorFilter: payload.actorFilter
        },
        isAdmin
      );
      if (!r.ok) return jsonNoStore({ success: false, error: r.error, ...( 'code' in r && r.code ? { code: r.code } : {}) }, r.status);
      result = r;
      break;
    }
    default:
      return jsonNoStore({ success: false, error: `Unknown Pro Studio action: ${action}` }, 400);
  }

  if (shouldPersist) {
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return jsonNoStore({ success: false, error: persistRes.error || 'Failed to persist Pro Studio action.' }, 503);
    }
  }
  return jsonNoStore({ success: true, result }, status);
}
