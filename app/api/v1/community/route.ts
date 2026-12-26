import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { verifyCommunityEntitlement } from '@/lib/services/subscriptionService';
import { CloudflareEnv, resolveRuntimeEnvAsync } from '@/lib/env';
import { safeParseJsonBody } from '@/lib/services/validation';

async function authenticateApiKey(req: NextRequest, env: CloudflareEnv) {
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!bearer || !bearer.startsWith('cos_live_')) {
    return { error: NextResponse.json({ success: false, error: 'Missing or invalid Bearer API key' }, { status: 401 }) };
  }
  await ensureDatabaseHydrated(env);
  const apiKey = dbOperations.verifyCommunityApiKey(bearer);
  if (!apiKey) {
    return { error: NextResponse.json({ success: false, error: 'Invalid or revoked API key' }, { status: 401 }) };
  }
  const ent = verifyCommunityEntitlement(
    apiKey.communityId,
    'api_webhooks',
    undefined,
    apiKey.scopeKey ? { scopeKey: apiKey.scopeKey } : undefined
  );
  if (!ent.allowed) {
    return {
      error: NextResponse.json(
        {
          success: false,
          error: ent.reason || 'Community Pro subscription required for API access',
          upgradeUrl: ent.upgradeUrl
        },
        { status: 403 }
      )
    };
  }
  return { apiKey };
}

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const auth = await authenticateApiKey(req, env);
  if ('error' in auth && auth.error) return auth.error;
  const { apiKey } = auth;

  if (!apiKey.scopes.includes('read')) {
    return NextResponse.json({ success: false, error: 'API key lacks "read" scope' }, { status: 403 });
  }

  const db = getDatabase();
  const community = db.communities.find((c) => c.id === apiKey.communityId);
  if (!community) {
    return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
  }

  const membersCount = db.memberships.filter(
    (m) =>
      m.communityId === community.id &&
      m.moderationStatus !== 'suspended' &&
      m.status !== 'left' &&
      m.status !== 'removed' &&
      m.status !== 'suspended' &&
      m.status !== 'pending'
  ).length;
  const openRequests = db.requests.filter(
    (r) => r.communityId === community.id && ['open', 'receiving_offers', 'in_progress'].includes(r.status)
  );
  const activeTasks = db.tasks.filter((t) => t.communityId === community.id && t.status !== 'completed');
  const verifiedOutcomes = db.outcomes.filter((o) => o.communityId === community.id);

  await persistDatabaseNow(env);

  const effectiveScopeKey = apiKey.scopeKey || `community:${community.id}`;
  const isPlatformScoped = effectiveScopeKey.startsWith('discord:') || effectiveScopeKey.startsWith('telegram:');
  return NextResponse.json({
    success: true,
    scopeKey: effectiveScopeKey,
    scopeRestricted: isPlatformScoped,
    community: {
      id: community.id,
      name: community.name,
      slug: community.slug,
      description: community.description,
      branding: community.branding || null
    },
    stats: {
      membersCount,
      openRequestsCount: openRequests.length,
      activeTasksCount: activeTasks.length,
      verifiedOutcomesCount: verifiedOutcomes.length
    },
    openRequests,
    requests: openRequests,
    activeTasks,
    verifiedOutcomes
  });
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const auth = await authenticateApiKey(req, env);
  if ('error' in auth && auth.error) return auth.error;
  const { apiKey } = auth;

  if (!apiKey.scopes.includes('write')) {
    return NextResponse.json({ success: false, error: 'API key lacks "write" scope' }, { status: 403 });
  }

  const parsedBody = await safeParseJsonBody<{ action?: string; payload?: Record<string, any> }>(req);
  if (!parsedBody.ok) {
    return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
  }
  const action = String(parsedBody.data?.action || '').trim();
  const payload = parsedBody.data?.payload || {};

  // Reject cross-community or cross-scope overrides from API key clients
  if (payload.communityId && String(payload.communityId).trim() !== apiKey.communityId) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: API key cannot target another community' },
      { status: 403 }
    );
  }
  if (apiKey.scopeKey && payload.scopeKey && String(payload.scopeKey).trim() !== apiKey.scopeKey) {
    return NextResponse.json(
      { success: false, error: 'Forbidden: API key cannot target another workspace scope' },
      { status: 403 }
    );
  }

  if (action === 'create_request') {
    const db = getDatabase();
    const community = db.communities.find((c) => c.id === apiKey.communityId);
    if (!community) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
    }
    const title = String(payload.title || '').trim();
    if (!title) {
      return NextResponse.json({ success: false, error: 'payload.title is required' }, { status: 400 });
    }
    const created = dbOperations.createRequest({
      communityId: apiKey.communityId,
      creatorId: apiKey.createdBy,
      title,
      description: String(payload.description || title).trim(),
      category: String(payload.category || 'cat_core'),
      skillsRequired: Array.isArray(payload.skillsRequired) ? payload.skillsRequired : ['API Integration'],
      priority: ['low', 'medium', 'high', 'urgent'].includes(payload.priority) ? payload.priority : 'medium',
      deadline: payload.deadline || new Date(Date.now() + 7 * 86400000).toISOString(),
      status: 'open',
      visibility: 'community'
    });
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Failed to persist request' },
        { status: 503 }
      );
    }
    return NextResponse.json({ success: true, scopeKey: apiKey.scopeKey || `community:${apiKey.communityId}`, result: created });
  }

  if (action === 'create_announcement') {
    const title = String(payload.title || '').trim();
    const message = String(payload.message || '').trim();
    if (!title || !message) {
      return NextResponse.json({ success: false, error: 'payload.title and payload.message are required' }, { status: 400 });
    }
    const requestedChannels = payload.channels || { inApp: true, discord: true, telegram: true };
    const effectiveChannels = {
      inApp: Boolean(requestedChannels.inApp ?? true),
      discord: apiKey.scopeKey?.startsWith('telegram:') ? false : Boolean(requestedChannels.discord),
      telegram: apiKey.scopeKey?.startsWith('discord:') ? false : Boolean(requestedChannels.telegram)
    };
    const created = await dbOperations.createAnnouncement(
      {
        communityId: apiKey.communityId,
        scopeKey: apiKey.scopeKey,
        authorId: apiKey.createdBy,
        title,
        message,
        category: ['update', 'urgent', 'bounty', 'event'].includes(payload.category) ? payload.category : 'update',
        pinned: Boolean(payload.pinned),
        channels: effectiveChannels
      },
      env
    );
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Failed to persist announcement' },
        { status: 503 }
      );
    }
    return NextResponse.json({ success: true, scopeKey: apiKey.scopeKey || `community:${apiKey.communityId}`, result: created });
  }

  return NextResponse.json(
    { success: false, error: `Unsupported v1 API action "${action}". Supported: create_request, create_announcement` },
    { status: 400 }
  );
}
