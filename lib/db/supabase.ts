// Community OS — Authoritative Supabase PostgreSQL Client & Multi-Tenant Adapter
// Server-side only: never expose service role key to browser

import crypto from 'crypto';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  CloudflareEnv,
  resolveRuntimeEnvAsync,
  resolveSupabaseCredentials
} from '../env';

let supabaseInstance: SupabaseClient | null = null;
let supabaseCacheKey: string | null = null;

export function isSupabaseConfigured(explicitEnv?: CloudflareEnv): boolean {
  const creds = resolveSupabaseCredentials(explicitEnv);
  return Boolean(creds.url && creds.key);
}

export function getSupabaseClient(explicitEnv?: CloudflareEnv): SupabaseClient | null {
  const creds = resolveSupabaseCredentials(explicitEnv);
  if (!creds.url || !creds.key) {
    return null;
  }

  const keyDigest = crypto.createHash('sha256').update(creds.key).digest('hex').slice(0, 16);
  const nextCacheKey = `${creds.url}:${keyDigest}`;
  if (supabaseInstance && supabaseCacheKey === nextCacheKey) {
    return supabaseInstance;
  }

  try {
    const isNewOpaqueKey =
      creds.key.startsWith('sb_secret_') || creds.key.startsWith('sb_publishable_');
    const customFetch: typeof fetch | undefined = isNewOpaqueKey
      ? (input, init) => {
          const baseHeaders = init?.headers || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined);
          const headers = new Headers(baseHeaders);
          if (!headers.has('apikey')) {
            headers.set('apikey', creds.key);
          }
          const authHeader = headers.get('Authorization');
          if (authHeader === `Bearer ${creds.key}`) {
            headers.delete('Authorization');
          }
          return globalThis.fetch(input, { ...(init || {}), headers });
        }
      : undefined;

    supabaseInstance = createClient(creds.url, creds.key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      },
      ...(customFetch ? { global: { fetch: customFetch } } : {})
    });
    supabaseCacheKey = nextCacheKey;
    return supabaseInstance;
  } catch (err) {
    console.error('[Supabase Init Error]:', err);
    return null;
  }
}

export interface SupabaseHealthProbe {
  configured: boolean;
  urlConfigured: boolean;
  secretKeyConfigured: boolean;
  connected: boolean;
  schema20261201Applied: boolean;
  latencyMs?: number;
  error?: string;
}

export async function probeSupabaseHealth(explicitEnv?: CloudflareEnv): Promise<SupabaseHealthProbe> {
  await resolveRuntimeEnvAsync(explicitEnv);
  const creds = resolveSupabaseCredentials(explicitEnv);
  const configured = Boolean(creds.url && creds.key);
  if (!configured) {
    const missingParts: string[] = [];
    if (!creds.hasUrl) missingParts.push(creds.urlError || 'SUPABASE_URL');
    if (!creds.hasSecretKey) missingParts.push(creds.keyError || 'SUPABASE_SECRET_KEY');
    return {
      configured: false,
      urlConfigured: creds.hasUrl,
      secretKeyConfigured: creds.hasSecretKey,
      connected: false,
      schema20261201Applied: false,
      error: creds.keyError || `Missing or invalid Cloudflare runtime env: ${missingParts.join(' and ')}`
    };
  }

  const client = getSupabaseClient(explicitEnv);
  if (!client) {
    return {
      configured: true,
      urlConfigured: creds.hasUrl,
      secretKeyConfigured: creds.hasSecretKey,
      connected: false,
      schema20261201Applied: false,
      error: 'Failed to initialize Supabase client'
    };
  }

  const startedAt = Date.now();
  try {
    // Use GET .limit(1) rather than HEAD { head: true } so HTTP 401/403 JSON error payloads are preserved
    const pingRes = await client.from('users').select('id').limit(1);
    if (pingRes.error) {
      const msg =
        [pingRes.error.message, pingRes.error.code, pingRes.error.details, pingRes.error.hint]
          .filter(Boolean)
          .join(' — ') || 'Supabase query rejected';
      const permissionHint = /permission denied/i.test(msg)
        ? ' — Run migration 20261208_fix_service_role_table_grants.sql in Supabase SQL Editor and confirm SUPABASE_SECRET_KEY holds your Supabase secret key.'
        : '';
      return {
        configured: true,
        urlConfigured: creds.hasUrl,
        secretKeyConfigured: creds.hasSecretKey,
        connected: false,
        schema20261201Applied: false,
        latencyMs: Date.now() - startedAt,
        error: `${msg}${permissionHint}`
      };
    }

    const [sessCheck, memCheck, invCheck] = await Promise.all([
      client.from('auth_sessions').select('id, token_hash, revoked_at, absolute_expires_at').limit(1),
      client.from('memberships').select('id, platform, external_user_id, external_chat_id').limit(1),
      client.from('invite_codes').select('id, require_group_verification').limit(1)
    ]);

    const schemaError = sessCheck.error?.message || memCheck.error?.message || invCheck.error?.message;
    return {
      configured: true,
      urlConfigured: creds.hasUrl,
      secretKeyConfigured: creds.hasSecretKey,
      connected: true,
      schema20261201Applied: !sessCheck.error && !memCheck.error && !invCheck.error,
      latencyMs: Date.now() - startedAt,
      error: schemaError || undefined
    };
  } catch (err: any) {
    return {
      configured: true,
      urlConfigured: creds.hasUrl,
      secretKeyConfigured: creds.hasSecretKey,
      connected: false,
      schema20261201Applied: false,
      latencyMs: Date.now() - startedAt,
      error: err?.message || 'Supabase connectivity check failed'
    };
  }
}

function hashSessionTokenForDb(rawOrHash: string): string {
  const clean = String(rawOrHash || '').trim();
  if (/^[a-f0-9]{64}$/i.test(clean)) return clean.toLowerCase();
  return crypto.createHash('sha256').update(clean).digest('hex');
}

export async function findSessionByTokenHashInSupabase(
  tokenHash: string,
  explicitEnv?: CloudflareEnv
): Promise<any | null> {
  const client = getSupabaseClient(explicitEnv);
  if (!client || !tokenHash) return null;
  try {
    const cleanHash = tokenHash.toLowerCase();
    const { data: byHash, error: err1 } = await client
      .from('auth_sessions')
      .select('*')
      .eq('token_hash', cleanHash)
      .maybeSingle();
    if (!err1 && byHash) return byHash;

    // Fallback for legacy rows keyed by token = hash or legacy pre-migration token
    const { data: byTok } = await client
      .from('auth_sessions')
      .select('*')
      .eq('token', cleanHash)
      .maybeSingle();
    return byTok || null;
  } catch (err: any) {
    console.warn('[Supabase Session Lookup Warning]:', err?.message || err);
    return null;
  }
}

export async function touchSessionInSupabase(
  sessionId: string,
  lastActiveAt: string,
  expiresAt: string,
  explicitEnv?: CloudflareEnv
): Promise<void> {
  const client = getSupabaseClient(explicitEnv);
  if (!client || !sessionId) return;
  try {
    await client
      .from('auth_sessions')
      .update({ last_active_at: lastActiveAt, expires_at: expiresAt })
      .eq('id', sessionId);
  } catch {
    // Non-fatal if column not yet migrated
  }
}

export async function deleteSessionFromSupabase(tokenOrHash: string, explicitEnv?: CloudflareEnv): Promise<void> {
  const client = getSupabaseClient(explicitEnv);
  if (!client || !tokenOrHash) return;
  const tokenHash = hashSessionTokenForDb(tokenOrHash);
  const revokedAt = new Date().toISOString();
  try {
    await client
      .from('auth_sessions')
      .update({ revoked_at: revokedAt })
      .eq('token_hash', tokenHash);
  } catch {
    // ignore if revoked_at column absent before migration
  }
  try {
    await client.from('auth_sessions').delete().eq('token_hash', tokenHash);
  } catch {
    // ignore
  }
  try {
    await client.from('auth_sessions').delete().eq('token', tokenHash);
    if (tokenOrHash !== tokenHash) {
      await client.from('auth_sessions').delete().eq('token', tokenOrHash);
    }
  } catch (err: any) {
    console.warn('[Supabase Session Delete Warning]:', err?.message || err);
  }
}

export async function deleteUserSessionsFromSupabase(userId: string, explicitEnv?: CloudflareEnv): Promise<void> {
  const client = getSupabaseClient(explicitEnv);
  if (!client || !userId) return;
  try {
    await client.from('auth_sessions').delete().eq('user_id', userId);
  } catch (err: any) {
    console.warn('[Supabase User Sessions Delete Warning]:', err?.message || err);
  }
}

export async function deleteMembershipFromSupabase(
  communityId: string,
  userId: string,
  explicitEnv?: CloudflareEnv
): Promise<void> {
  const client = getSupabaseClient(explicitEnv);
  if (!client || !communityId || !userId) return;
  try {
    await client.from('memberships').delete().eq('community_id', communityId).eq('user_id', userId);
  } catch (err: any) {
    console.warn('[Supabase Membership Delete Warning]:', err?.message || err);
  }
}

export type SupabaseDeleteResult = { ok: boolean; error?: string };

export async function deleteExternalAuthFromSupabase(
  userId: string,
  provider: 'discord' | 'telegram',
  explicitEnv?: CloudflareEnv
): Promise<SupabaseDeleteResult> {
  const client = getSupabaseClient(explicitEnv);
  if (!client || !userId || !provider) return { ok: true };
  try {
    const { error } = await client
      .from('external_auth_accounts')
      .delete()
      .eq('user_id', userId)
      .eq('provider', provider);
    if (error) {
      const msg = `external_auth_accounts delete failed: ${error.message}`;
      console.warn('[Supabase External Auth Delete Warning]:', msg);
      return { ok: false, error: msg };
    }
    return { ok: true };
  } catch (err: any) {
    const msg = String(err?.message || err);
    console.warn('[Supabase External Auth Delete Warning]:', msg);
    return { ok: false, error: msg };
  }
}

export async function deleteUserFromSupabase(
  userId: string,
  explicitEnv?: CloudflareEnv
): Promise<SupabaseDeleteResult> {
  const client = getSupabaseClient(explicitEnv);
  if (!client || !userId) return { ok: true };
  const steps: Array<{ table: string; column: string }> = [
    { table: 'auth_sessions', column: 'user_id' },
    { table: 'external_auth_accounts', column: 'user_id' },
    { table: 'auth_accounts', column: 'user_id' },
    { table: 'memberships', column: 'user_id' },
    { table: 'identity_challenges', column: 'user_id' },
    { table: 'notifications', column: 'user_id' },
    { table: 'users', column: 'id' }
  ];
  const errors: string[] = [];
  for (const step of steps) {
    try {
      const { error } = await client.from(step.table).delete().eq(step.column, userId);
      if (error) {
        const msg = `${step.table}: ${error.message}`;
        console.warn('[Supabase User Delete Warning]:', msg);
        errors.push(msg);
      }
    } catch (err: any) {
      const msg = `${step.table}: ${err?.message || err}`;
      console.warn('[Supabase User Delete Warning]:', msg);
      errors.push(msg);
    }
  }
  if (errors.length > 0) {
    return { ok: false, error: errors.join('; ') };
  }
  return { ok: true };
}

export async function deleteWebhookFromSupabase(
  webhookId: string,
  explicitEnv?: CloudflareEnv
): Promise<SupabaseDeleteResult> {
  const client = getSupabaseClient(explicitEnv);
  if (!client || !webhookId) return { ok: true };
  try {
    const { error } = await client.from('outbound_webhooks').delete().eq('id', webhookId);
    if (error) {
      const msg = `outbound_webhooks delete failed: ${error.message}`;
      console.warn('[Supabase Webhook Delete Warning]:', msg);
      return { ok: false, error: msg };
    }
    return { ok: true };
  } catch (err: any) {
    const msg = String(err?.message || err);
    console.warn('[Supabase Webhook Delete Warning]:', msg);
    return { ok: false, error: msg };
  }
}

export async function recordBotWebhookDedupeInSupabase(
  interactionId: string,
  platform: 'discord' | 'telegram' | 'whop',
  explicitEnv?: CloudflareEnv
): Promise<boolean | null> {
  const client = getSupabaseClient(explicitEnv);
  if (!client || !interactionId) return null;
  try {
    const { error } = await client.from('bot_webhook_dedupe').insert({
      interaction_id: interactionId,
      platform,
      received_at: new Date().toISOString()
    });
    if (!error) return true;
    if (error.code === '23505' || String(error.message || '').toLowerCase().includes('duplicate')) {
      return false;
    }
    return null;
  } catch {
    return null;
  }
}

export async function releaseBotWebhookDedupeInSupabase(
  interactionId: string,
  explicitEnv?: CloudflareEnv
): Promise<void> {
  const client = getSupabaseClient(explicitEnv);
  if (!client || !interactionId) return;
  try {
    await client.from('bot_webhook_dedupe').delete().eq('interaction_id', interactionId);
  } catch (err: any) {
    console.warn('[Supabase Bot Dedupe Release Warning]:', err?.message || err);
  }
}

export async function deleteBotConversationStateFromSupabase(
  stateId: string,
  explicitEnv?: CloudflareEnv
): Promise<SupabaseDeleteResult> {
  const client = getSupabaseClient(explicitEnv);
  if (!client || !stateId) return { ok: true };
  try {
    const { error } = await client.from('bot_conversation_states').delete().eq('id', stateId);
    if (error) {
      const msg = `bot_conversation_states delete failed: ${error.message}`;
      console.warn('[Supabase Bot State Delete Warning]:', msg);
      return { ok: false, error: msg };
    }
    return { ok: true };
  } catch (err: any) {
    const msg = String(err?.message || err);
    console.warn('[Supabase Bot State Delete Warning]:', msg);
    return { ok: false, error: msg };
  }
}

export async function claimTaskAtomicInSupabase(
  taskId: string,
  userId: string,
  explicitEnv?: CloudflareEnv
): Promise<{ claimed: boolean; reason: string } | null> {
  const client = getSupabaseClient(explicitEnv);
  if (!client) return null;
  try {
    const { data, error } = await client.rpc('claim_task_atomic', {
      p_task_id: taskId,
      p_user_id: userId
    });
    if (error || !Array.isArray(data) || data.length === 0) return null;
    return { claimed: Boolean(data[0].claimed), reason: String(data[0].reason || '') };
  } catch {
    return null;
  }
}

export async function redeemInviteAtomicInSupabase(
  code: string,
  explicitEnv?: CloudflareEnv
): Promise<{ redeemed: boolean; reason: string } | null> {
  const client = getSupabaseClient(explicitEnv);
  if (!client) return null;
  try {
    const { data, error } = await client.rpc('redeem_invite_atomic', { p_code: code });
    if (error || !Array.isArray(data) || data.length === 0) return null;
    return { redeemed: Boolean(data[0].redeemed), reason: String(data[0].reason || '') };
  } catch {
    return null;
  }
}

export async function consumeMembershipEntryTicketInSupabase(
  tokenHash: string,
  externalUserId: string,
  explicitEnv?: CloudflareEnv
): Promise<{ consumed: boolean; communityId?: string; externalChatId?: string; reason: string } | null> {
  const client = getSupabaseClient(explicitEnv);
  if (!client) return null;
  try {
    const { data, error } = await client.rpc('consume_membership_entry_ticket', {
      p_token_hash: tokenHash,
      p_external_user_id: externalUserId
    });
    if (error || !Array.isArray(data) || data.length === 0) return null;
    return {
      consumed: Boolean(data[0].consumed),
      communityId: data[0].community_id || undefined,
      externalChatId: data[0].external_chat_id || undefined,
      reason: String(data[0].reason || '')
    };
  } catch {
    return null;
  }
}

export async function deleteCommunityConnectionFromSupabase(
  platform: 'discord' | 'telegram',
  externalChatId: string,
  explicitEnv?: CloudflareEnv
): Promise<SupabaseDeleteResult> {
  const client = getSupabaseClient(explicitEnv);
  if (!client || !externalChatId) return { ok: true };
  try {
    const { error } = await client
      .from('community_connections')
      .delete()
      .eq('platform', platform)
      .eq('external_chat_id', externalChatId);
    if (error) {
      const msg = `community_connections delete failed: ${error.message}`;
      console.warn('[Supabase Connection Delete Warning]:', msg);
      return { ok: false, error: msg };
    }
    return { ok: true };
  } catch (err: any) {
    const msg = String(err?.message || err);
    console.warn('[Supabase Connection Delete Warning]:', msg);
    return { ok: false, error: msg };
  }
}

const COMMUNITY_RESET_TABLES = [
  'requests',
  'offers',
  'tasks',
  'contributions',
  'commitments',
  'mutual_attestations',
  'disputes',
  'outcomes',
  'execution_plans',
  'expert_profiles',
  'appointments',
  'task_handoffs',
  'intents',
  'knowledge_articles',
  'source_cards',
  'polls',
  'community_events',
  'announcements',
  'invite_codes',
  'moderation_actions',
  'notifications',
  'scheduled_posts',
  'daily_check_ins',
  'daily_quest_completions',
  'qotd_prompts',
  'qotd_responses',
  'kudos_records',
  'community_challenges',
  'challenge_participants',
  'community_teams',
  'earned_badges',
  'meet_matches'
] as const;

export async function deleteCommunityWorkspaceDataFromSupabase(
  communityId: string,
  removedOutcomeIds: string[],
  explicitEnv?: CloudflareEnv
): Promise<{ ok: boolean; errors: string[] }> {
  const trimmed = String(communityId || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'all') {
    return { ok: false, errors: ['A specific non-empty communityId is required.'] };
  }
  const client = getSupabaseClient(explicitEnv);
  if (!client) {
    return { ok: true, errors: [] };
  }
  const errors: string[] = [];
  const outcomeIds = Array.from(new Set(removedOutcomeIds.filter((id) => typeof id === 'string' && id.trim().length > 0)));
  if (outcomeIds.length > 0) {
    const { error } = await client
      .from('portfolio_items')
      .delete()
      .in('outcome_record_id', outcomeIds);
    if (error && error.code !== '42P01' && error.code !== 'PGRST205') {
      errors.push(`portfolio_items: ${error.message}`);
    }
  }
  for (const table of COMMUNITY_RESET_TABLES) {
    const { error } = await client.from(table).delete().eq('community_id', trimmed);
    if (error && error.code !== '42P01' && error.code !== 'PGRST205') {
      errors.push(`${table}: ${error.message}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

export async function acceptOfferAtomicInSupabase(
  offerId: string,
  explicitEnv?: CloudflareEnv
): Promise<{ accepted: boolean; reason: string } | null> {
  const client = getSupabaseClient(explicitEnv);
  if (!client) return null;
  try {
    const { data, error } = await client.rpc('accept_offer_atomic', { p_offer_id: offerId });
    if (error || !Array.isArray(data) || data.length === 0) return null;
    return { accepted: Boolean(data[0].accepted), reason: String(data[0].reason || '') };
  } catch {
    return null;
  }
}

export async function recordMonthlyActiveMemberInSupabase(
  params: {
    workspaceId: string;
    ownerUserId: string;
    monthKey: string;
    identityKey: string;
    userId?: string;
    platform: 'web' | 'telegram' | 'discord';
    externalUserId?: string;
    communityId?: string;
    scopeKey?: string;
    maxMam: number;
  },
  explicitEnv?: CloudflareEnv
): Promise<{
  allowed: boolean;
  newlyCounted: boolean;
  alreadyCounted: boolean;
  currentCount: number;
  reason?: string;
  entryId?: string;
  rpcErrorCode?: string;
  rpcErrorMessage?: string;
} | null> {
  const client = getSupabaseClient(explicitEnv);
  if (!client) return null;
  const baseArgs = {
    p_workspace_id: params.workspaceId,
    p_owner_user_id: params.ownerUserId,
    p_month_key: params.monthKey,
    p_identity_key: params.identityKey,
    p_user_id: params.userId || null,
    p_platform: params.platform,
    p_external_user_id: params.externalUserId || null,
    p_community_id: params.communityId || null,
    p_max_mam: params.maxMam
  };
  try {
    let { data, error } = await client.rpc('record_workspace_monthly_active_member', {
      ...baseArgs,
      p_scope_key: params.scopeKey || null
    });
    // NEVER drop scope_key by falling back to the 9-arg RPC when a scoped call is requested!
    if (error && error.code === 'PGRST202') {
      if (params.scopeKey) {
        console.error('[MAM RPC Error]: 10-arg scoped record_workspace_monthly_active_member missing (PGRST202). Refusing to drop scope_key. Apply migration 20261225_canonical_billing_mam_credits_repair.sql.');
        return {
          allowed: false,
          newlyCounted: false,
          alreadyCounted: false,
          currentCount: 0,
          reason: 'mam_scoped_rpc_missing',
          rpcErrorCode: 'SCOPED_RPC_MISSING',
          rpcErrorMessage: 'Scoped MAM RPC is not deployed; apply migration 20261225_canonical_billing_mam_credits_repair.sql'
        };
      }
      console.warn('[MAM RPC] 10-arg record_workspace_monthly_active_member not found (PGRST202); retrying legacy 9-arg signature for unscoped call.');
      const legacyRes = await client.rpc('record_workspace_monthly_active_member', baseArgs);
      data = legacyRes.data;
      error = legacyRes.error;
    }
    if (error) {
      console.error('[MAM RPC Error]:', error.code || 'UNKNOWN', error.message || 'Unknown RPC failure');
      return {
        allowed: false,
        newlyCounted: false,
        alreadyCounted: false,
        currentCount: 0,
        reason: 'mam_rpc_error',
        rpcErrorCode: String(error.code || 'RPC_ERROR'),
        rpcErrorMessage: String(error.message || 'Supabase MAM RPC failed')
      };
    }
    if (!data) {
      console.error('[MAM RPC Error]: EMPTY_RESPONSE');
      return {
        allowed: false,
        newlyCounted: false,
        alreadyCounted: false,
        currentCount: 0,
        reason: 'mam_rpc_empty',
        rpcErrorCode: 'EMPTY_RESPONSE',
        rpcErrorMessage: 'Supabase MAM RPC returned empty data'
      };
    }
    return {
      allowed: Boolean((data as any).allowed),
      newlyCounted: Boolean((data as any).newly_counted),
      alreadyCounted: Boolean((data as any).already_counted),
      currentCount: Number((data as any).current_count || 0),
      reason: (data as any).reason || undefined,
      entryId: (data as any).entry_id ? String((data as any).entry_id) : undefined
    };
  } catch (err: any) {
    console.error('[MAM RPC Exception]:', err?.message || err);
    return {
      allowed: false,
      newlyCounted: false,
      alreadyCounted: false,
      currentCount: 0,
      reason: 'mam_rpc_exception',
      rpcErrorCode: 'EXCEPTION',
      rpcErrorMessage: String(err?.message || err)
    };
  }
}

export type HydrationScope = 'auth' | 'full';

export const CORE_AUTH_COLLECTION_KEYS = [
  'users',
  'authAccounts',
  'sessions',
  'communities',
  'memberships',
  'externalAuthAccounts',
  'communityConnections',
  'externalMemberships',
  'membershipEntryTickets'
] as const;

const FULL_SNAPSHOT_DOMAIN_KEYS = [
  'requests',
  'offers',
  'tasks',
  'contributions',
  'subscriptions',
  'billingWorkspaces',
  'monthlyActiveMembersLedger',
  'monthlyActiveWarnings',
  'referrals',
  'identityChallenges',
  'groupConnectionChallenges',
  'auditLogs',
  'polls',
  'plans',
  'expertProfiles',
  'appointments',
  'handoffs',
  'intents',
  'attestations',
  'disputes',
  'outcomes',
  'portfolioItems',
  'personalGoals',
  'savedItems',
  'supportTickets',
  'openProjects',
  'openRooms',
  'skillProofs',
  'skillExchangeListings',
  'skillExchangeMatches',
  'relayChallenges',
  'feedbackRequests',
  'ideaEntries',
  'focusSprints',
  'ownerIntegrationProposals',
  'growthEvents',
  'personalLimitsConfigs',
  'creditPricingConfigs',
  'personalUsageLedger',
  'creditTransactions',
  'personalBoosts',
  'qualifiedReferrals',
  'personalStorageFiles',
  'workspaceProTrials',
  'shareLinkSlotAddons',
  'promoPostSubmissions',
  'knowledge',
  'sourceCards',
  'links',
  'events',
  'agentKits',
  'notifications',
  'announcements',
  'inviteCodes',
  'moderationActions',
  'pendingCheckouts',
  'scheduledPosts',
  'communityApiKeys',
  'outboundWebhooks',
  'webhookDeliveries',
  'webhookEvents',
  'botConversationStates',
  'botInteractionLogs',
  'experienceSettings',
  'dailyCheckIns',
  'dailyQuestCompletions',
  'qotdPrompts',
  'qotdResponses',
  'kudosRecords',
  'communityChallenges',
  'challengeParticipants',
  'communityTeams',
  'customBadges',
  'earnedBadges',
  'memberExperiencePrefs',
  'meetMatches'
] as const;

const tableSyncSignatures = new Map<string, string>();
const hydratedFullSnapshotUrls = new Set<string>();

function getSupabaseUrlCachePrefix(explicitEnv?: CloudflareEnv): string {
  return resolveSupabaseCredentials(explicitEnv).url || 'default';
}

function computeCollectionDigest(value: unknown): string {
  try {
    return crypto.createHash('sha256').update(JSON.stringify(value ?? [])).digest('hex');
  } catch {
    return String(Date.now());
  }
}

export function buildFullSnapshotPayload(dbData: any): Record<string, any> {
  const fullSnapshotPayload: Record<string, any> = {};
  for (const domainKey of FULL_SNAPSHOT_DOMAIN_KEYS) {
    const val = dbData?.[domainKey] || [];
    if (domainKey === 'auditLogs') fullSnapshotPayload[domainKey] = val.slice(0, 250);
    else if (domainKey === 'notifications' || domainKey === 'botInteractionLogs' || domainKey === 'botConversationStates') {
      fullSnapshotPayload[domainKey] = val.slice(0, 300);
    } else if (domainKey === 'webhookDeliveries' || domainKey === 'webhookEvents') {
      fullSnapshotPayload[domainKey] = val.slice(0, 200);
    } else {
      fullSnapshotPayload[domainKey] = val;
    }
  }
  return fullSnapshotPayload;
}

export function markHydratedCollectionDigests(
  dbData: any,
  scope: HydrationScope = 'full',
  explicitEnv?: CloudflareEnv,
  usedSnapshotFastPath = false
): void {
  if (!dbData || typeof dbData !== 'object') return;
  const prefix = getSupabaseUrlCachePrefix(explicitEnv);
  const keys: readonly string[] =
    scope === 'auth' ? CORE_AUTH_COLLECTION_KEYS : [...CORE_AUTH_COLLECTION_KEYS, ...FULL_SNAPSHOT_DOMAIN_KEYS];
  for (const key of keys) {
    tableSyncSignatures.set(`${prefix}::${key}`, computeCollectionDigest(dbData[key]));
  }
  if (scope === 'auth') {
    for (const extraKey of [
      'billingWorkspaces',
      'monthlyActiveMembersLedger',
      'monthlyActiveWarnings',
      'subscriptions',
      'notifications'
    ]) {
      tableSyncSignatures.set(`${prefix}::${extraKey}`, computeCollectionDigest(dbData[extraKey]));
    }
  }
  const singletonValue = {
    dataMode: dbData.dataMode || 'production',
    processedInteractionIds: (dbData.processedInteractionIds || []).slice(0, 500)
  };
  tableSyncSignatures.set(`${prefix}::singleton_state`, computeCollectionDigest(singletonValue));
  if (scope === 'full') {
    hydratedFullSnapshotUrls.add(prefix);
    if (usedSnapshotFastPath) {
      tableSyncSignatures.set(
        `${prefix}::full_db_snapshot_v1`,
        computeCollectionDigest(buildFullSnapshotPayload(dbData))
      );
    }
  }
}

async function safeUpsert(
  client: SupabaseClient,
  table: string,
  rows: Record<string, any>[],
  onConflict = 'id',
  syncErrors?: string[]
): Promise<number> {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  try {
    const { error } = await client.from(table).upsert(rows, { onConflict });
    if (error) {
      console.warn(`[Supabase Sync] ${table} upsert warning:`, error.message);
      if (syncErrors) syncErrors.push(`${table}: ${error.message}`);
      return 0;
    }
    return rows.length;
  } catch (err: any) {
    const msg = err?.message || String(err);
    console.warn(`[Supabase Sync] ${table} exception:`, msg);
    if (syncErrors) syncErrors.push(`${table}: ${msg}`);
    return 0;
  }
}

/**
 * Sync in-memory/JSON store cleanly with Supabase PostgreSQL using dirty-collection diffing
 * so Cloudflare Workers stays far below the 50-subrequest limit per invocation.
 */
export async function syncDatabaseToSupabase(
  dbData: any,
  explicitEnv?: CloudflareEnv,
  options?: { scope?: HydrationScope }
): Promise<{ success: boolean; syncedCount: number; error?: string }> {
  const client = getSupabaseClient(explicitEnv);
  if (!client) {
    return { success: false, syncedCount: 0, error: 'Supabase credentials not configured' };
  }

  const syncScope: HydrationScope = options?.scope || 'full';
  const urlPrefix = getSupabaseUrlCachePrefix(explicitEnv);
  let count = 0;
  const criticalErrors: string[] = [];
  const nextDigestsToCommit: Array<{ key: string; digest: string }> = [];

  const isCollectionDirty = (collectionKey: string, collectionData: any): boolean => {
    const sigKey = `${urlPrefix}::${collectionKey}`;
    const nextDigest = computeCollectionDigest(collectionData);
    return tableSyncSignatures.get(sigKey) !== nextDigest;
  };

  const syncCollectionIfDirty = async (
    collectionKey: string,
    table: string,
    buildRows: () => Record<string, any>[],
    onConflict = 'id',
    syncErrors?: string[]
  ): Promise<number> => {
    const rawCollection = dbData?.[collectionKey];
    const sigKey = `${urlPrefix}::${collectionKey}`;
    if (!Array.isArray(rawCollection) || rawCollection.length === 0) {
      const emptyDigest = computeCollectionDigest([]);
      if (tableSyncSignatures.get(sigKey) !== emptyDigest) {
        nextDigestsToCommit.push({ key: sigKey, digest: emptyDigest });
      }
      return 0;
    }
    const nextDigest = computeCollectionDigest(rawCollection);
    if (tableSyncSignatures.get(sigKey) === nextDigest) {
      return 0;
    }
    const rows = buildRows();
    if (!Array.isArray(rows) || rows.length === 0) {
      tableSyncSignatures.set(sigKey, nextDigest);
      return 0;
    }
    const errBefore = syncErrors ? syncErrors.length : 0;
    const synced = await safeUpsert(client, table, rows, onConflict, syncErrors);
    const hadNewError = syncErrors ? syncErrors.length > errBefore : false;
    if (!hadNewError && synced > 0) {
      nextDigestsToCommit.push({ key: sigKey, digest: nextDigest });
    }
    return synced;
  };

  try {
    const userIds = new Set((dbData.users || []).map((u: any) => u.id));
    const commIds = new Set((dbData.communities || []).map((c: any) => c.id));
    const requestIds = new Set((dbData.requests || []).map((r: any) => r.id));

    // 1. Users
    count += await syncCollectionIfDirty(
      'users',
      'users',
      () =>
        (dbData.users || []).map((u: any) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          avatar: u.avatar || null,
          bio: u.bio || null,
          platform_role: u.platformRole || 'user',
          created_at: u.createdAt || new Date().toISOString(),
          identities: u.identities || {},
          passport: u.passport || {},
          privacy: u.privacy || {}
        })),
      'id',
      criticalErrors
    );

    // 1b. Auth Accounts
    count += await syncCollectionIfDirty('authAccounts', 'auth_accounts', () =>
      (dbData.authAccounts || [])
        .filter((a: any) => userIds.has(a.id))
        .map((a: any) => ({
          id: a.id,
          user_id: a.id,
          email: a.email,
          password_hash: a.passwordHash || null,
          salt: a.salt || null,
          email_verified: Boolean(a.emailVerified),
          password_reset_token: a.resetToken || null,
          password_reset_expires_at: a.resetTokenExpiry || null,
          created_at: a.createdAt || new Date().toISOString(),
          updated_at: a.updatedAt || a.createdAt || new Date().toISOString()
        }))
    );

    // 1c. Auth Sessions (store ONLY SHA-256 hash, never plaintext session token)
    if (Array.isArray(dbData.sessions) && isCollectionDirty('sessions', dbData.sessions)) {
      const validSessions = dbData.sessions
        .filter((s: any) => !s.revokedAt && (s.tokenHash || s.token) && userIds.has(s.userId))
        .slice(-200);
      if (validSessions.length > 0) {
        const sessionRows = validSessions.map((s: any) => {
          const tHash = s.tokenHash || hashSessionTokenForDb(s.token);
          return {
            id: s.id || `sess_${tHash.slice(0, 16)}`,
            user_id: s.userId,
            token_hash: tHash,
            token: tHash,
            provider: s.provider || null,
            external_user_id: s.externalUserId || null,
            user_agent: s.userAgent || null,
            ip: s.ip || null,
            last_active_at: s.lastActiveAt || s.createdAt || new Date().toISOString(),
            expires_at: s.expiresAt || new Date(Date.now() + 30 * 86400000).toISOString(),
            absolute_expires_at: s.absoluteExpiresAt || new Date(Date.now() + 90 * 86400000).toISOString(),
            revoked_at: s.revokedAt || null,
            created_at: s.createdAt || new Date().toISOString()
          };
        });
        const synced = await safeUpsert(client, 'auth_sessions', sessionRows, 'id');
        if (synced === 0) {
          const fallbackSynced = await safeUpsert(
            client,
            'auth_sessions',
            validSessions.map((s: any) => {
              const tHash = s.tokenHash || hashSessionTokenForDb(s.token);
              return {
                id: s.id || tHash,
                user_id: s.userId,
                token: tHash,
                user_agent: s.userAgent || null,
                ip: s.ip || null,
                expires_at: s.expiresAt || new Date(Date.now() + 30 * 86400000).toISOString(),
                created_at: s.createdAt || new Date().toISOString()
              };
            }),
            'token'
          );
          count += fallbackSynced;
          if (fallbackSynced > 0) {
            nextDigestsToCommit.push({
              key: `${urlPrefix}::sessions`,
              digest: computeCollectionDigest(dbData.sessions)
            });
          }
        } else {
          count += synced;
          nextDigestsToCommit.push({
            key: `${urlPrefix}::sessions`,
            digest: computeCollectionDigest(dbData.sessions)
          });
        }
      }
    }

    // 2. Communities
    count += await syncCollectionIfDirty(
      'communities',
      'communities',
      () =>
        (dbData.communities || []).map((c: any) => ({
          id: c.id,
          slug: c.slug || c.id,
          name: c.name,
          tagline: c.description?.slice(0, 120) || null,
          description: c.description || null,
          category: c.category || 'General',
          avatar: c.avatar || null,
          cover_image: c.coverImage || null,
          owner_id: c.ownerId || null,
          rules: c.rules || [],
          welcome_message: c.welcomeMessage || '',
          branding: c.branding || {},
          settings: c.settings || {},
          contribution_categories: c.contributionCategories || [],
          discord_config: c.discordConfig || {},
          telegram_config: c.telegramConfig || {},
          connected_discord_servers: c.connectedDiscordServers || [],
          connected_telegram_groups: c.connectedTelegramGroups || [],
          created_at: c.createdAt || new Date().toISOString()
        })),
      'id',
      criticalErrors
    );

    // 3. Memberships
    count += await syncCollectionIfDirty(
      'memberships',
      'memberships',
      () =>
        (dbData.memberships || [])
          .filter((m: any) => commIds.has(m.communityId) && userIds.has(m.userId))
          .map((m: any) => ({
            id: m.id,
            community_id: m.communityId,
            user_id: m.userId,
            role: m.role || 'member',
            platform: m.platform || null,
            external_user_id: m.externalUserId || null,
            external_chat_id: m.externalChatId || null,
            status: m.status || (m.moderationStatus === 'suspended' ? 'suspended' : 'verified'),
            verification_method: m.verificationMethod || 'manual',
            verified_at: m.verifiedAt || m.joinedAt || null,
            last_verified_at: m.lastVerifiedAt || m.joinedAt || null,
            revoked_at: m.revokedAt || null,
            revocation_reason: m.revocationReason || null,
            joined_at: m.joinedAt || new Date().toISOString(),
            first_meaningful_action_at: m.firstMeaningfulActionAt || null,
            onboarding_status: m.onboardingStatus || 'started',
            moderation_status: m.moderationStatus || 'active',
            warnings_count: Number(m.warningsCount || 0),
            moderation_note: m.moderationNote || null
          })),
      'id',
      criticalErrors
    );

    // 3b. External Auth Accounts
    count += await syncCollectionIfDirty('externalAuthAccounts', 'external_auth_accounts', () =>
      (dbData.externalAuthAccounts || [])
        .filter((a: any) => userIds.has(a.userId) && a.provider && a.providerUserId)
        .map((a: any) => ({
          id: a.id,
          user_id: a.userId,
          provider: a.provider,
          provider_user_id: a.providerUserId,
          provider_username: a.providerUsername || null,
          provider_email: a.providerEmail || null,
          verified_email: Boolean(a.verifiedEmail),
          linked_at: a.linkedAt || new Date().toISOString(),
          last_authenticated_at: a.lastAuthenticatedAt || null
        }))
    );

    // 3c. Community Connections
    count += await syncCollectionIfDirty('communityConnections', 'community_connections', () =>
      (dbData.communityConnections || [])
        .filter((c: any) => commIds.has(c.communityId) && c.platform && c.externalChatId)
        .map((c: any) => ({
          id: c.id,
          community_id: c.communityId,
          platform: c.platform,
          external_chat_id: c.externalChatId,
          external_chat_name: c.externalChatName || null,
          connection_status: c.connectionStatus || 'connected_and_verified',
          bot_installed: Boolean(c.botInstalled),
          permissions_verified: Boolean(c.permissionsVerified),
          connected_by: c.connectedBy || null,
          connected_at: c.connectedAt || new Date().toISOString(),
          last_verified_at: c.lastVerifiedAt || null
        }))
    );

    // 3d. External Memberships
    count += await syncCollectionIfDirty('externalMemberships', 'external_memberships', () =>
      (dbData.externalMemberships || [])
        .filter((em: any) => commIds.has(em.communityId) && em.platform && em.externalChatId && em.externalUserId)
        .map((em: any) => ({
          id: em.id,
          platform: em.platform,
          external_chat_id: em.externalChatId,
          external_user_id: em.externalUserId,
          community_id: em.communityId,
          user_id: userIds.has(em.userId) ? em.userId : null,
          status: em.status || 'verified',
          verification_method: em.verificationMethod || null,
          last_verified_at: em.lastVerifiedAt || new Date().toISOString()
        }))
    );

    // 3e. Membership Entry Tickets
    count += await syncCollectionIfDirty('membershipEntryTickets', 'membership_entry_tickets', () =>
      (dbData.membershipEntryTickets || [])
        .filter((t: any) => commIds.has(t.communityId) && t.tokenHash)
        .slice(0, 250)
        .map((t: any) => ({
          id: t.id,
          token_hash: t.tokenHash,
          platform: t.platform,
          external_user_id: t.externalUserId,
          external_chat_id: t.externalChatId,
          community_id: t.communityId,
          user_id: t.userId || null,
          status: t.status || 'active',
          created_at: t.createdAt || new Date().toISOString(),
          expires_at: t.expiresAt,
          used_at: t.usedAt || null
        }))
    );

    // 3f. Core Billing, MAM & Notifications (synced in both 'auth' and 'full' scopes when dirty)
    // Persist every per-scope subscription row independently (aligned with 20261226 composite unique index
    // on (community_id, COALESCE(scope_key, 'community:' || community_id))). Never collapse scopes into 1 row.
    count += await syncCollectionIfDirty('subscriptions', 'subscriptions', () =>
      (dbData.subscriptions || [])
        .filter((s: any) => commIds.has(s.communityId))
        .map((s: any) => ({
          id: s.id,
          community_id: s.communityId,
          scope_key: s.scopeKey || `community:${s.communityId}`,
          scope_platform: s.scopePlatform || 'community',
          scope_external_id: s.scopeExternalId || null,
          scope_label: s.scopeLabel || null,
          tier: s.tier || 'free',
          status: s.status || 'active',
          provider: s.provider || 'whop',
          provider_customer_id: s.providerCustomerId || null,
          provider_subscription_id: s.providerSubscriptionId || null,
          provider_payment_id: s.providerPaymentId || null,
          provider_invoice_id: s.providerInvoiceId || null,
          provider_checkout_config_id: s.providerCheckoutConfigId || null,
          provider_plan_id: s.providerPlanId || null,
          last_verified_provider_state: s.lastVerifiedProviderState || null,
          current_period_start: s.currentPeriodStart || null,
          current_period_end: s.currentPeriodEnd || null,
          grace_period_start: s.gracePeriodStart || null,
          grace_period_end: s.gracePeriodEnd || null,
          cancel_at_period_end: Boolean(s.cancelAtPeriodEnd),
          cancel_requested_at: s.cancelRequestedAt || null,
          provider_canceled_at: s.providerCanceledAt || null,
          canceled_at: s.canceledAt || null,
          amount_usd: typeof s.amountUsd === 'number' && Number.isFinite(s.amountUsd) ? s.amountUsd : 0.0,
          paid_amount_minor_units: Number.isInteger(s.paidAmountMinorUnits) ? s.paidAmountMinorUnits : null,
          paid_currency: s.paidCurrency || null,
          currency: s.currency || '',
          billing_interval: s.billingInterval || 'unknown',
          billing_type: s.billingType || null,
          last_payment_event_id: s.lastPaymentEventId || null,
          last_payment_at: s.lastPaymentAt || null,
          created_at: s.createdAt || new Date().toISOString(),
          updated_at: s.updatedAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty(
      'billingWorkspaces',
      'billing_workspaces',
      () =>
        (dbData.billingWorkspaces || [])
          .filter((w: any) => userIds.has(w.ownerUserId))
          .map((w: any) => ({
            id: w.id,
            owner_user_id: w.ownerUserId,
            tier: w.tier || 'free',
            status: w.status || 'active',
            provider: w.provider || 'manual',
            provider_customer_id: w.providerCustomerId || null,
            provider_subscription_id: w.providerSubscriptionId || null,
            provider_plan_id: w.providerPlanId || null,
            amount_usd: Number(w.amountUsd || 0),
            currency: w.currency || 'USD',
            billing_interval: w.billingInterval || 'month',
            current_period_start: w.currentPeriodStart || new Date().toISOString(),
            current_period_end: w.currentPeriodEnd || new Date(Date.now() + 365 * 86400000).toISOString(),
            cancel_at_period_end: Boolean(w.cancelAtPeriodEnd),
            canceled_at: w.canceledAt || null,
            grace_period_start: w.gracePeriodStart || null,
            grace_period_end: w.gracePeriodEnd || null,
            last_payment_event_id: w.lastPaymentEventId || null,
            last_payment_at: w.lastPaymentAt || null,
            last_payment_event_at: w.lastPaymentEventAt || null,
            last_payment_status: w.lastPaymentStatus || null,
            community_mode: w.communityMode || 'unified',
            active_telegram_group_ids: w.activeTelegramGroupIds || [],
            active_discord_server_ids: w.activeDiscordServerIds || [],
            created_at: w.createdAt || new Date().toISOString(),
            updated_at: w.updatedAt || new Date().toISOString()
          })),
      'id'
    );

    count += await syncCollectionIfDirty(
      'monthlyActiveMembersLedger',
      'monthly_active_members_ledger',
      () => {
        const deduped = new Map<string, any>();
        for (const e of dbData.monthlyActiveMembersLedger || []) {
          const key = `${e.workspaceId}:${e.monthKey}:${e.identityKey}:${e.scopeKey || ''}`;
          const prev = deduped.get(key);
          if (!prev || String(e.lastSeenAt || '') >= String(prev.lastSeenAt || '')) {
            deduped.set(key, e);
          }
        }
        return Array.from(deduped.values()).map((e: any) => ({
          id: e.id,
          workspace_id: e.workspaceId,
          owner_user_id: e.ownerUserId,
          month_key: e.monthKey,
          identity_key: e.identityKey,
          scope_key: e.scopeKey || null,
          user_id: e.userId || null,
          platform: e.platform || 'web',
          external_user_id: e.externalUserId || null,
          community_id: e.communityId || null,
          first_seen_at: e.firstSeenAt || new Date().toISOString(),
          last_seen_at: e.lastSeenAt || new Date().toISOString()
        }));
      },
      'id'
    );

    count += await syncCollectionIfDirty(
      'monthlyActiveWarnings',
      'monthly_active_warnings',
      () =>
        (dbData.monthlyActiveWarnings || []).map((w: any) => ({
          id: w.id,
          workspace_id: w.workspaceId,
          month_key: w.monthKey,
          threshold_pct: Number(w.thresholdPct || 80),
          sent_at: w.sentAt || new Date().toISOString()
        })),
      'workspace_id,month_key,threshold_pct'
    );

    count += await syncCollectionIfDirty('notifications', 'notifications', () =>
      (dbData.notifications || [])
        .slice(0, 300)
        .filter((n: any) => commIds.has(n.communityId) || n.communityId === 'all')
        .map((n: any) => ({
          id: n.id,
          user_id: n.userId,
          community_id: n.communityId,
          title: n.title,
          message: n.message,
          link_url: n.linkUrl || '/?tab=hub',
          type: n.type || 'event',
          read: Boolean(n.read),
          channel_attempts: n.channelAttempts || {},
          created_at: n.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('auditLogs', 'audit_logs', () =>
      (dbData.auditLogs || []).slice(0, 250).map((a: any) => ({
        id: a.id,
        community_id: a.communityId || null,
        actor_id: a.actorId || null,
        action: a.action || 'event',
        details: a.details || null,
        timestamp: a.timestamp || new Date().toISOString()
      }))
    );

    if (syncScope === 'full') {
    // 4. Requests & Offers
    count += await syncCollectionIfDirty(
      'requests',
      'requests',
      () =>
        (dbData.requests || [])
          .filter((r: any) => commIds.has(r.communityId) && userIds.has(r.creatorId))
          .map((r: any) => ({
            id: r.id,
            community_id: r.communityId,
            creator_id: r.creatorId,
            title: r.title,
            description: r.description || null,
            category: r.category || null,
            skills_required: r.skillsRequired || [],
            priority: r.priority || 'medium',
            deadline: r.deadline || null,
            status: r.status || 'open',
            visibility: r.visibility || 'community',
            created_at: r.createdAt || new Date().toISOString()
          })),
      'id',
      criticalErrors
    );

    count += await syncCollectionIfDirty(
      'offers',
      'offers',
      () =>
        (dbData.offers || [])
          .filter((o: any) => requestIds.has(o.requestId) && userIds.has(o.memberId))
          .map((o: any) => ({
            id: o.id,
            request_id: o.requestId,
            specialist_id: o.memberId,
            proposal: o.proposedHelp || 'Helper offer submitted',
            skills_offered: Array.isArray(o.skills) ? o.skills : [],
            status: o.status || 'pending',
            created_at: o.createdAt || new Date().toISOString()
          })),
      'id',
      criticalErrors
    );

    // 5. Tasks
    count += await syncCollectionIfDirty(
      'tasks',
      'tasks',
      () =>
        (dbData.tasks || [])
          .filter((t: any) => commIds.has(t.communityId))
          .map((t: any) => ({
            id: t.id,
            community_id: t.communityId,
            plan_id: t.planId || null,
            request_id: requestIds.has(t.requestId) ? t.requestId : null,
            assignee_id: userIds.has(t.assigneeId) ? t.assigneeId : null,
            title: t.title,
            description: t.description || null,
            status: t.status || 'todo',
            deadline: t.deadline || null,
            deliverable_url: t.deliverableUrl || null,
            created_at: t.createdAt || new Date().toISOString()
          })),
      'id',
      criticalErrors
    );

    // 6. Contributions
    count += await syncCollectionIfDirty(
      'contributions',
      'contributions',
      () => {
        const taskIds = new Set((dbData.tasks || []).map((t: any) => t.id));
        return (dbData.contributions || [])
          .filter((cnt: any) => commIds.has(cnt.communityId) && userIds.has(cnt.memberId || cnt.contributorId))
          .map((cnt: any) => ({
            id: cnt.id,
            community_id: cnt.communityId,
            contributor_id: cnt.memberId || cnt.contributorId,
            task_id: taskIds.has(cnt.relatedTaskId || cnt.taskId) ? cnt.relatedTaskId || cnt.taskId : null,
            title: cnt.title,
            description: cnt.description || null,
            evidence_url:
              cnt.evidenceUrl ||
              (Array.isArray(cnt.evidence) && cnt.evidence[0]?.url) ||
              '',
            status: cnt.reviewStatus || cnt.status || 'pending',
            peer_reviews: cnt.evidence || cnt.peerReviews || [],
            submitted_at: cnt.submissionDate || cnt.submittedAt || cnt.createdAt || new Date().toISOString()
          }));
      },
      'id',
      criticalErrors
    );

    // 7. Referrals
    count += await syncCollectionIfDirty('referrals', 'referrals', () =>
      (dbData.referrals || [])
        .filter((r: any) => commIds.has(r.communityId) && userIds.has(r.referrerUserId))
        .map((r: any) => ({
          id: r.id,
          referral_code: r.referralCode,
          community_id: r.communityId,
          referrer_user_id: r.referrerUserId,
          referred_user_id: userIds.has(r.referredUserId) ? r.referredUserId : null,
          target_type: r.targetType || 'community',
          target_id: r.targetId || null,
          clicks_count: r.clicksCount || 0,
          conversions_count: r.conversionsCount || 0,
          created_at: r.createdAt || new Date().toISOString(),
          last_clicked_at: r.lastClickedAt || null
        }))
    );

    // 8. Challenges
    count += await syncCollectionIfDirty('identityChallenges', 'identity_challenges', () =>
      (dbData.identityChallenges || [])
        .filter((ch: any) => userIds.has(ch.userId))
        .map((ch: any) => ({
          id: ch.id,
          code: ch.code,
          user_id: ch.userId,
          platform: ch.platform,
          is_used: Boolean(ch.isUsed),
          created_at: ch.createdAt || new Date().toISOString(),
          expires_at: ch.expiresAt || new Date(Date.now() + 900000).toISOString()
        }))
    );

    count += await syncCollectionIfDirty('groupConnectionChallenges', 'group_connection_challenges', () =>
      (dbData.groupConnectionChallenges || [])
        .filter((ch: any) => commIds.has(ch.communityId))
        .map((ch: any) => ({
          id: ch.id,
          code: ch.code,
          community_id: ch.communityId,
          created_by: userIds.has(ch.createdBy) ? ch.createdBy : null,
          platform: ch.platform,
          is_used: Boolean(ch.isUsed),
          created_at: ch.createdAt || new Date().toISOString(),
          expires_at: ch.expiresAt || new Date(Date.now() + 900000).toISOString()
        }))
    );

    // 9. Remaining Domain Collections (only synced when dirty!)
    count += await syncCollectionIfDirty('polls', 'polls', () =>
      (dbData.polls || [])
        .filter((p: any) => commIds.has(p.communityId))
        .map((p: any) => ({
          id: p.id,
          community_id: p.communityId,
          creator_id: p.creatorId,
          question: p.question,
          question_ar: p.questionAr || null,
          alternatives: p.alternatives || [],
          status: p.status || 'open',
          winning_alternative_id: p.winningAlternativeId || null,
          execution_plan_id: p.executionPlanId || null,
          created_at: p.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('plans', 'execution_plans', () =>
      (dbData.plans || [])
        .filter((p: any) => commIds.has(p.communityId))
        .map((p: any) => ({
          id: p.id,
          community_id: p.communityId,
          source_poll_id: p.sourcePollId || null,
          title: p.title,
          agreed_outcome: p.agreedOutcome || null,
          lead_owner_id: p.leadOwnerId || null,
          deadline: p.deadline || null,
          tasks: p.tasks || [],
          status: p.status || 'draft',
          created_at: p.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('expertProfiles', 'expert_profiles', () =>
      (dbData.expertProfiles || [])
        .filter((e: any) => commIds.has(e.communityId))
        .map((e: any) => ({
          id: e.id,
          community_id: e.communityId,
          member_id: e.memberId,
          declared_skills: e.declaredSkills || [],
          verified_specialties: e.verifiedSpecialties || [],
          experience_bio: e.experienceBio || '',
          available_hours_per_week: e.availableHoursPerWeek || 2,
          assistance_categories: e.assistanceCategories || [],
          available_slots: e.availableSlots || [],
          total_consultations: e.totalConsultations || 0
        }))
    );

    count += await syncCollectionIfDirty('appointments', 'appointments', () =>
      (dbData.appointments || [])
        .filter((a: any) => commIds.has(a.communityId))
        .map((a: any) => ({
          id: a.id,
          community_id: a.communityId,
          expert_profile_id: a.expertProfileId,
          member_id: a.memberId,
          requested_slot: a.requestedSlot,
          topic: a.topic,
          status: a.status || 'requested',
          created_at: a.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('handoffs', 'task_handoffs', () =>
      (dbData.handoffs || [])
        .filter((h: any) => commIds.has(h.communityId))
        .map((h: any) => ({
          id: h.id,
          community_id: h.communityId,
          task_id: h.taskId,
          previous_owner_id: h.previousOwnerId,
          next_owner_id: h.nextOwnerId,
          context_notes: h.contextNotes || null,
          transferred_evidence: h.transferredEvidence || [],
          accepted: Boolean(h.accepted),
          transferred_at: h.transferredAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('intents', 'intents', () =>
      (dbData.intents || [])
        .filter((i: any) => commIds.has(i.communityId))
        .map((i: any) => ({
          id: i.id,
          community_id: i.communityId,
          member_id: i.memberId,
          intent_type: i.intentType,
          target_title: i.targetTitle || null,
          target_id: i.targetId,
          status: i.status || 'declared',
          created_at: i.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('attestations', 'mutual_attestations', () =>
      (dbData.attestations || [])
        .filter((a: any) => commIds.has(a.communityId))
        .map((a: any) => ({
          id: a.id,
          community_id: a.communityId,
          related_objective: a.relatedObjective,
          party_one_id: a.partyOneId,
          party_one_confirmed: Boolean(a.partyOneConfirmed),
          party_one_statement: a.partyOneStatement || '',
          party_two_id: a.partyTwoId,
          party_two_confirmed: Boolean(a.partyTwoConfirmed),
          party_two_statement: a.partyTwoStatement || '',
          evidence_links: a.evidenceLinks || [],
          status: a.status || 'pending',
          resolution_notes: a.resolutionNotes || null,
          created_at: a.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('disputes', 'disputes', () =>
      (dbData.disputes || [])
        .filter((d: any) => commIds.has(d.communityId))
        .map((d: any) => ({
          id: d.id,
          community_id: d.communityId,
          contribution_id: d.contributionId,
          filed_by_id: d.filedById,
          reason: d.reason,
          evidence_links: d.evidenceLinks || [],
          assigned_reviewer_id: d.assignedReviewerId || null,
          status: d.status || 'open',
          resolution_notes: d.resolutionNotes || null,
          audit_trail: d.auditTrail || [],
          created_at: d.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('outcomes', 'outcomes', () =>
      (dbData.outcomes || [])
        .filter((o: any) => commIds.has(o.communityId))
        .map((o: any) => ({
          id: o.id,
          community_id: o.communityId,
          objective: o.objective,
          participating_member_ids: o.participatingMemberIds || [],
          delivered_result: o.deliveredResult,
          confirmation_status: o.confirmationStatus || 'pending',
          evidence_urls: o.evidenceUrls || [],
          date: o.date || new Date().toISOString(),
          shareable: Boolean(o.shareable)
        }))
    );

    count += await syncCollectionIfDirty('portfolioItems', 'portfolio_items', () =>
      (dbData.portfolioItems || []).map((p: any) => ({
        id: p.id,
        user_id: p.userId,
        outcome_record_id: p.outcomeRecordId,
        title: p.title,
        role_description: p.roleDescription || '',
        community_name: p.communityName || '',
        featured: Boolean(p.featured),
        is_public: p.isPublic !== false
      }))
    );

    count += await syncCollectionIfDirty('knowledge', 'knowledge_articles', () =>
      (dbData.knowledge || [])
        .filter((k: any) => commIds.has(k.communityId))
        .map((k: any) => ({
          id: k.id,
          community_id: k.communityId,
          title: k.title,
          title_ar: k.titleAr || null,
          content: k.content,
          category: k.category || null,
          author_id: k.authorId,
          created_at: k.createdAt || new Date().toISOString(),
          last_reviewed_date: k.lastReviewedDate || new Date().toISOString(),
          review_due_interval_days: k.reviewDueIntervalDays || 30,
          version: k.version || 1,
          status: k.status || 'current',
          sources: k.sources || [],
          superseded_by_id: k.supersededById || null
        }))
    );

    count += await syncCollectionIfDirty('sourceCards', 'source_cards', () =>
      (dbData.sourceCards || [])
        .filter((s: any) => commIds.has(s.communityId))
        .map((s: any) => ({
          id: s.id,
          community_id: s.communityId,
          factual_claim: s.factualClaim,
          primary_source: s.primarySource,
          source_context: s.sourceContext || '',
          reviewer_id: s.reviewerId,
          reviewed_date: s.reviewedDate || new Date().toISOString(),
          uncertainty_notes: s.uncertaintyNotes || null,
          is_current: s.isCurrent !== false
        }))
    );

    count += await syncCollectionIfDirty('links', 'action_links', () =>
      (dbData.links || [])
        .filter((l: any) => commIds.has(l.communityId))
        .map((l: any) => ({
          id: l.id,
          community_id: l.communityId,
          link_type: l.linkType,
          slug: l.slug,
          title: l.title,
          description: l.description || '',
          target_entity_id: l.targetEntityId || null,
          audience: l.audience || 'public',
          required_role: l.requiredRole || null,
          expires_at: l.expiresAt || null,
          max_uses: l.maxUses ?? null,
          is_revoked: Boolean(l.isRevoked),
          referral_code: l.referralCode || null,
          stats: l.stats || {},
          created_at: l.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('events', 'community_events', () =>
      (dbData.events || [])
        .filter((e: any) => commIds.has(e.communityId))
        .map((e: any) => ({
          id: e.id,
          community_id: e.communityId,
          title: e.title,
          description: e.description || '',
          date: e.date || new Date().toISOString(),
          location: e.location || '',
          rsvps: e.rsvps || [],
          confirmed_attendees: e.confirmedAttendees || []
        }))
    );

    count += await syncCollectionIfDirty('agentKits', 'agent_kits', () =>
      (dbData.agentKits || [])
        .filter((k: any) => commIds.has(k.communityId))
        .map((k: any) => ({
          id: k.id,
          community_id: k.communityId,
          name: k.name,
          name_ar: k.nameAr || null,
          trigger_event: k.trigger,
          conditions: k.conditions || '',
          allowed_actions: k.allowedActions || [],
          requires_human_approval: Boolean(k.requiresHumanApproval),
          status: k.status || 'active',
          execution_count: k.executionCount || 0,
          last_executed_at: k.lastExecutedAt || null,
          action_log: k.actionLog || []
        }))
    );



    count += await syncCollectionIfDirty('announcements', 'announcements', () =>
      (dbData.announcements || [])
        .filter((a: any) => commIds.has(a.communityId))
        .map((a: any) => ({
          id: a.id,
          community_id: a.communityId,
          author_id: a.authorId,
          title: a.title,
          message: a.message,
          category: a.category || 'update',
          pinned: Boolean(a.pinned),
          channels: a.channels || {},
          delivery_status: a.deliveryStatus || {},
          created_at: a.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('inviteCodes', 'invite_codes', () =>
      (dbData.inviteCodes || [])
        .filter((i: any) => commIds.has(i.communityId))
        .map((i: any) => ({
          id: i.id,
          community_id: i.communityId,
          code: i.code,
          created_by: i.createdBy,
          role_assigned: i.roleAssigned || 'member',
          max_uses: i.maxUses || 1,
          uses_count: i.usesCount || 0,
          expires_at: i.expiresAt || null,
          is_revoked: Boolean(i.isRevoked),
          require_group_verification: Boolean(i.requireGroupVerification),
          created_at: i.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('moderationActions', 'moderation_actions', () =>
      (dbData.moderationActions || [])
        .filter((m: any) => commIds.has(m.communityId))
        .map((m: any) => ({
          id: m.id,
          community_id: m.communityId,
          target_user_id: m.targetUserId,
          actor_id: m.actorId,
          action: m.action,
          reason: m.reason || '',
          created_at: m.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('pendingCheckouts', 'pending_checkouts', () =>
      (dbData.pendingCheckouts || [])
        .filter((p: any) => commIds.has(p.communityId))
        .map((p: any) => ({
          id: p.id,
          community_id: p.communityId,
          scope_key: p.scopeKey || null,
          scope_platform: p.scopePlatform || null,
          scope_external_id: p.scopeExternalId || null,
          billing_workspace_id: p.billingWorkspaceId || null,
          owner_user_id: p.ownerUserId || null,
          user_id: p.userId,
          plan_id: p.planId,
          provider: p.provider || 'whop',
          checkout_url: p.checkoutUrl,
          whop_checkout_config_id: p.whopCheckoutConfigId || null,
          status: p.status || 'pending',
          invalidated_reason: p.invalidatedReason || null,
          created_at: p.createdAt || new Date().toISOString(),
          expires_at: p.expiresAt || new Date(Date.now() + 86400000).toISOString(),
          completed_at: p.completedAt || null
        }))
    );

    count += await syncCollectionIfDirty('scheduledPosts', 'scheduled_posts', () =>
      (dbData.scheduledPosts || [])
        .filter((p: any) => commIds.has(p.communityId))
        .map((p: any) => ({
          id: p.id,
          community_id: p.communityId,
          scope_key: p.scopeKey || null,
          author_id: p.authorId,
          title: p.title,
          message: p.message,
          channels: p.channels || {},
          scheduled_for: p.scheduledFor,
          status: p.status || 'scheduled',
          processing_started_at: p.processingStartedAt || null,
          claim_id: p.claimId || null,
          attempts: typeof p.attempts === 'number' && Number.isFinite(p.attempts) ? p.attempts : 0,
          max_attempts: typeof p.maxAttempts === 'number' && Number.isFinite(p.maxAttempts) ? p.maxAttempts : 3,
          next_retry_at: p.nextRetryAt || null,
          delivery_status: p.deliveryStatus || null,
          published_at: p.publishedAt || null,
          error: p.error || null,
          created_at: p.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('communityApiKeys', 'community_api_keys', () =>
      (dbData.communityApiKeys || [])
        .filter((k: any) => commIds.has(k.communityId))
        .map((k: any) => ({
          id: k.id,
          community_id: k.communityId,
          scope_key: k.scopeKey || null,
          name: k.name,
          key_prefix: k.keyPrefix,
          key_hash: k.keyHash,
          scopes: k.scopes || ['read'],
          created_by: k.createdBy,
          created_at: k.createdAt || new Date().toISOString(),
          last_used_at: k.lastUsedAt || null,
          revoked_at: k.revokedAt || null
        }))
    );

    count += await syncCollectionIfDirty('outboundWebhooks', 'outbound_webhooks', () =>
      (dbData.outboundWebhooks || [])
        .filter((w: any) => commIds.has(w.communityId))
        .map((w: any) => ({
          id: w.id,
          community_id: w.communityId,
          scope_key: w.scopeKey || null,
          name: w.name,
          url: w.url,
          secret_hash: w.secretHash,
          events: w.events || [],
          active: Boolean(w.active),
          created_by: w.createdBy,
          created_at: w.createdAt || new Date().toISOString(),
          last_triggered_at: w.lastTriggeredAt || null
        }))
    );

    count += await syncCollectionIfDirty('webhookDeliveries', 'webhook_deliveries', () => {
      const hookIds = new Set((dbData.outboundWebhooks || []).map((w: any) => w.id));
      return (dbData.webhookDeliveries || [])
        .slice(0, 200)
        .filter((d: any) => commIds.has(d.communityId) && hookIds.has(d.webhookId))
        .map((d: any) => ({
          id: d.id,
          webhook_id: d.webhookId,
          community_id: d.communityId,
          event_type: d.eventType,
          status_code: d.statusCode ?? null,
          success: Boolean(d.success),
          error: d.error || null,
          delivered_at: d.deliveredAt || new Date().toISOString()
        }));
    });

    count += await syncCollectionIfDirty('webhookEvents', 'payment_webhook_events', () =>
      (dbData.webhookEvents || []).slice(0, 200).map((e: any) => ({
        id: e.id,
        provider: e.provider || 'whop',
        event_id: e.eventId,
        event_type: e.eventType,
        community_id: commIds.has(e.communityId) ? e.communityId : null,
        scope_key: e.scopeKey || null,
        provider_subscription_id: e.providerSubscriptionId || null,
        provider_payment_id: e.providerPaymentId || null,
        provider_invoice_id: e.providerInvoiceId || null,
        provider_refund_id: e.providerRefundId || null,
        provider_dispute_id: e.providerDisputeId || null,
        provider_checkout_config_id: e.providerCheckoutConfigId || null,
        amount_minor_units: Number.isInteger(e.amountMinorUnits) ? e.amountMinorUnits : null,
        currency_decimals: Number.isInteger(e.currencyDecimals) ? e.currencyDecimals : null,
        amount_usd: typeof e.amountUsd === 'number' && Number.isFinite(e.amountUsd) ? e.amountUsd : null,
        currency: e.currency || null,
        payment_status: e.paymentStatus || null,
        payload: e.payload || {},
        processed: Boolean(e.processed),
        processed_at: e.processedAt || new Date().toISOString(),
        error: e.error || null,
        received_at: e.receivedAt || new Date().toISOString()
      }))
    );



    count += await syncCollectionIfDirty('botConversationStates', 'bot_conversation_states', () => {
      const nowMs = Date.now();
      return (dbData.botConversationStates || [])
        .filter((s: any) => s.expiresAt && new Date(s.expiresAt).getTime() > nowMs)
        .slice(0, 300)
        .map((s: any) => ({
          id: s.id,
          platform: s.platform,
          external_user_id: s.externalUserId,
          chat_id: s.chatId,
          community_id: s.communityId || null,
          flow: s.flow,
          step: s.step,
          payload: s.payload || {},
          created_at: s.createdAt || new Date().toISOString(),
          updated_at: s.updatedAt || new Date().toISOString(),
          expires_at: s.expiresAt
        }));
    });

    count += await syncCollectionIfDirty('botInteractionLogs', 'bot_interaction_logs', () =>
      (dbData.botInteractionLogs || []).slice(0, 300).map((l: any) => ({
        id: l.id,
        platform: l.platform,
        community_id: l.communityId || null,
        external_user_id: l.externalUserId || null,
        user_id: l.userId || null,
        chat_id: l.chatId || null,
        interaction_type: l.interactionType || 'command',
        action_name: l.actionName || 'unknown',
        status: l.status || 'ok',
        error_message: l.errorMessage || null,
        latency_ms: l.latencyMs ?? null,
        metadata: l.metadata || {},
        created_at: l.createdAt || new Date().toISOString()
      }))
    );

    count += await syncCollectionIfDirty('experienceSettings', 'community_experience_settings', () =>
      (dbData.experienceSettings || [])
        .filter((s: any) => commIds.has(s.communityId))
        .map((s: any) => ({
          id: s.id,
          community_id: s.communityId,
          enabled: s.enabled !== false,
          timezone: s.timezone || 'UTC',
          enable_check_in: s.enableCheckIn !== false,
          enable_daily_quest: s.enableDailyQuest !== false,
          enable_leaderboard: s.enableLeaderboard !== false,
          default_leaderboard_opt_in: Boolean(s.defaultLeaderboardOptIn),
          enable_challenges: s.enableChallenges !== false,
          enable_badges: s.enableBadges !== false,
          enable_team_competitions: s.enableTeamCompetitions !== false,
          enable_kudos: s.enableKudos !== false,
          enable_meet_someone: s.enableMeetSomeone !== false,
          enable_qotd: s.enableQotd !== false,
          skill_of_the_week: s.skillOfTheWeek || null,
          skill_of_the_week_reason: s.skillOfTheWeekReason || null,
          active_qotd_prompt: s.activeQotdPrompt || null,
          active_qotd_prompt_ar: s.activeQotdPromptAr || null,
          featured_memory_ids: s.featuredMemoryIds || [],
          updated_at: s.updatedAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('dailyCheckIns', 'daily_check_ins', () =>
      (dbData.dailyCheckIns || [])
        .filter((c: any) => commIds.has(c.communityId) && userIds.has(c.userId))
        .map((c: any) => ({
          id: c.id,
          community_id: c.communityId,
          user_id: c.userId,
          date_key: c.dateKey,
          streak_count: c.streakCount || 1,
          longest_streak: c.longestStreak || 1,
          note: c.note || null,
          created_at: c.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('dailyQuestCompletions', 'daily_quest_completions', () =>
      (dbData.dailyQuestCompletions || [])
        .filter((q: any) => commIds.has(q.communityId) && userIds.has(q.userId))
        .map((q: any) => ({
          id: q.id,
          community_id: q.communityId,
          user_id: q.userId,
          date_key: q.dateKey,
          quest_key: q.questKey,
          quest_title: q.questTitle,
          quest_title_ar: q.questTitleAr || null,
          linked_entity_type: q.linkedEntityType,
          linked_entity_id: q.linkedEntityId || null,
          verified_at: q.verifiedAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('qotdPrompts', 'qotd_prompts', () =>
      (dbData.qotdPrompts || [])
        .filter((p: any) => commIds.has(p.communityId))
        .map((p: any) => ({
          id: p.id,
          community_id: p.communityId,
          date_key: p.dateKey,
          prompt: p.prompt,
          prompt_ar: p.promptAr || null,
          created_by: p.createdBy,
          created_at: p.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('qotdResponses', 'qotd_responses', () =>
      (dbData.qotdResponses || [])
        .filter((r: any) => commIds.has(r.communityId) && userIds.has(r.userId))
        .map((r: any) => ({
          id: r.id,
          community_id: r.communityId,
          prompt_id: r.promptId,
          date_key: r.dateKey,
          user_id: r.userId,
          answer: r.answer,
          created_at: r.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('kudosRecords', 'kudos_records', () =>
      (dbData.kudosRecords || [])
        .filter((k: any) => commIds.has(k.communityId) && userIds.has(k.fromUserId) && userIds.has(k.toUserId))
        .map((k: any) => ({
          id: k.id,
          community_id: k.communityId,
          from_user_id: k.fromUserId,
          to_user_id: k.toUserId,
          linked_entity_type: k.linkedEntityType,
          linked_entity_id: k.linkedEntityId,
          category: k.category,
          message: k.message,
          created_at: k.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('communityChallenges', 'community_challenges', () =>
      (dbData.communityChallenges || [])
        .filter((ch: any) => commIds.has(ch.communityId))
        .map((ch: any) => ({
          id: ch.id,
          community_id: ch.communityId,
          title: ch.title,
          title_ar: ch.titleAr || null,
          description: ch.description || '',
          description_ar: ch.descriptionAr || null,
          mode: ch.mode || 'collective',
          schedule: ch.schedule || 'weekly',
          metric: ch.metric || 'verified_contributions',
          target_count: ch.targetCount || 5,
          start_date: ch.startDate,
          end_date: ch.endDate,
          status: ch.status || 'active',
          is_pro_feature: Boolean(ch.isProFeature),
          created_by: ch.createdBy,
          created_at: ch.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('challengeParticipants', 'challenge_participants', () =>
      (dbData.challengeParticipants || [])
        .filter((p: any) => commIds.has(p.communityId) && userIds.has(p.userId))
        .map((p: any) => ({
          id: p.id,
          challenge_id: p.challengeId,
          community_id: p.communityId,
          user_id: p.userId,
          team_id: p.teamId || null,
          joined_at: p.joinedAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('communityTeams', 'community_teams', () =>
      (dbData.communityTeams || [])
        .filter((t: any) => commIds.has(t.communityId))
        .map((t: any) => ({
          id: t.id,
          community_id: t.communityId,
          name: t.name,
          name_ar: t.nameAr || null,
          color: t.color || '#6366f1',
          member_ids: t.memberIds || [],
          created_by: t.createdBy,
          created_at: t.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('customBadges', 'custom_badges', () =>
      (dbData.customBadges || [])
        .filter((b: any) => commIds.has(b.communityId))
        .map((b: any) => ({
          id: b.id,
          community_id: b.communityId,
          badge_key: b.badgeKey,
          title: b.title,
          title_ar: b.titleAr || null,
          description: b.description || '',
          description_ar: b.descriptionAr || null,
          icon: b.icon || 'Award',
          criteria_type: b.criteriaType,
          threshold: b.threshold ?? null,
          is_active: b.isActive !== false,
          created_by: b.createdBy,
          created_at: b.createdAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('earnedBadges', 'earned_badges', () =>
      (dbData.earnedBadges || [])
        .filter((b: any) => commIds.has(b.communityId) && userIds.has(b.userId))
        .map((b: any) => ({
          id: b.id,
          community_id: b.communityId,
          user_id: b.userId,
          badge_key: b.badgeKey,
          title: b.title,
          title_ar: b.titleAr || null,
          description: b.description || '',
          description_ar: b.descriptionAr || null,
          icon: b.icon || 'Award',
          criteria_type: b.criteriaType,
          tier_source: b.tierSource || 'core',
          awarded_at: b.awardedAt || new Date().toISOString(),
          period_key: b.periodKey || null
        }))
    );

    count += await syncCollectionIfDirty('memberExperiencePrefs', 'member_experience_prefs', () =>
      (dbData.memberExperiencePrefs || [])
        .filter((p: any) => commIds.has(p.communityId) && userIds.has(p.userId))
        .map((p: any) => ({
          id: p.id,
          community_id: p.communityId,
          user_id: p.userId,
          leaderboard_opt_in: Boolean(p.leaderboardOptIn),
          meet_someone_opt_in: Boolean(p.meetSomeoneOptIn),
          public_cards_opt_in: p.publicCardsOptIn !== false,
          preferred_topics: p.preferredTopics || [],
          updated_at: p.updatedAt || new Date().toISOString()
        }))
    );

    count += await syncCollectionIfDirty('meetMatches', 'meet_matches', () =>
      (dbData.meetMatches || [])
        .filter((m: any) => commIds.has(m.communityId) && userIds.has(m.userOneId) && userIds.has(m.userTwoId))
        .map((m: any) => ({
          id: m.id,
          community_id: m.communityId,
          week_key: m.weekKey,
          user_one_id: m.userOneId,
          user_two_id: m.userTwoId,
          shared_skills: m.sharedSkills || [],
          reason: m.reason || '',
          reason_ar: m.reasonAr || null,
          user_one_accepted: Boolean(m.userOneAccepted),
          user_two_accepted: Boolean(m.userTwoAccepted),
          status: m.status || 'suggested',
          created_at: m.createdAt || new Date().toISOString(),
          matched_at: m.matchedAt || null
        }))
    );

    }

    const singletonValue = {
      dataMode: dbData.dataMode || 'production',
      processedInteractionIds: (dbData.processedInteractionIds || []).slice(0, 500)
    };
    const kvRows: Array<{ key: string; value: any; updated_at: string }> = [];
    if (isCollectionDirty('singleton_state', singletonValue)) {
      kvRows.push({
        key: 'singleton_state',
        value: singletonValue,
        updated_at: new Date().toISOString()
      });
    }

    if (syncScope === 'full' && hydratedFullSnapshotUrls.has(urlPrefix)) {
      const fullSnapshotPayload = buildFullSnapshotPayload(dbData);
      if (isCollectionDirty('full_db_snapshot_v1', fullSnapshotPayload)) {
        kvRows.push({
          key: 'full_db_snapshot_v1',
          value: fullSnapshotPayload,
          updated_at: new Date().toISOString()
        });
      }
    }

    if (kvRows.length > 0) {
      const errBefore = criticalErrors.length;
      await safeUpsert(client, 'app_state_kv', kvRows, 'key', criticalErrors);
      if (criticalErrors.length === errBefore) {
        for (const r of kvRows) {
          nextDigestsToCommit.push({
            key: `${urlPrefix}::${r.key}`,
            digest: computeCollectionDigest(r.value)
          });
        }
      }
    }

    for (const item of nextDigestsToCommit) {
      tableSyncSignatures.set(item.key, item.digest);
    }

    if (criticalErrors.length > 0) {
      const joined = criticalErrors.join('; ');
      const permissionHint = /permission denied/i.test(joined)
        ? ' (Run migration 20261208_fix_service_role_table_grants.sql in Supabase SQL Editor and verify SUPABASE_SECRET_KEY in Cloudflare Workers holds your Supabase secret key, not SUPABASE_PUBLISHABLE_KEY.)'
        : '';
      return { success: false, syncedCount: count, error: `${joined}${permissionHint}` };
    }
    return { success: true, syncedCount: count };
  } catch (err: any) {
    console.error('[Supabase Sync] Error during sync:', err.message);
    return { success: false, syncedCount: count, error: err.message };
  }
}

async function safeSelect(client: SupabaseClient, table: string, orderCol?: string, limit?: number): Promise<any[]> {
  try {
    let q: any = client.from(table).select('*');
    if (orderCol) q = q.order(orderCol, { ascending: false });
    if (limit) q = q.limit(limit);
    const { data, error } = await q;
    if (error) return [];
    return data || [];
  } catch {
    return [];
  }
}

/**
 * Hydrate database state from Supabase PostgreSQL (Edge / Cloudflare Workers Native).
 * - scope = 'auth': queries only the 10 core auth/routing tables (10 subrequests).
 * - scope = 'full': queries the 10 core tables + app_state_kv snapshot fast-path (10 subrequests when snapshot exists),
 *   falling back to full relational table scan only when full_db_snapshot_v1 has not yet been written.
 */
export async function hydrateDatabaseFromSupabase(
  explicitEnv?: CloudflareEnv,
  scope: HydrationScope = 'full'
): Promise<any | null> {
  const client = getSupabaseClient(explicitEnv);
  if (!client) return null;

  try {
    const [
      usersRes,
      accountsRes,
      sessionsRes,
      commsRes,
      memsRes,
      extAuthRows,
      commConnsRows,
      extMemsRows,
      entryTicketsRows,
      kvRows,
      subsRes,
      billingWorkspacesRows,
      mamLedgerRows,
      mamWarningsRows,
      notificationsRows
    ] = await Promise.all([
      client.from('users').select('*'),
      client.from('auth_accounts').select('*'),
      client.from('auth_sessions').select('*'),
      client.from('communities').select('*'),
      client.from('memberships').select('*'),
      safeSelect(client, 'external_auth_accounts'),
      safeSelect(client, 'community_connections'),
      safeSelect(client, 'external_memberships'),
      safeSelect(client, 'membership_entry_tickets', 'created_at', 250),
      safeSelect(client, 'app_state_kv'),
      safeSelect(client, 'subscriptions'),
      safeSelect(client, 'billing_workspaces'),
      safeSelect(client, 'monthly_active_members_ledger'),
      safeSelect(client, 'monthly_active_warnings'),
      safeSelect(client, 'notifications', 'created_at', 200)
    ]);

    if (usersRes.error || commsRes.error) {
      console.warn('[Supabase Hydrate Warning] Failed to query primary tables:', usersRes.error?.message || commsRes.error?.message);
      return null;
    }

    const singletonKv = (kvRows || []).find((row: any) => row.key === 'singleton_state')?.value || null;
    const fullSnapshotKv = (kvRows || []).find((row: any) => row.key === 'full_db_snapshot_v1')?.value || null;

    let reqsRes: any = { data: [] };
    let offersRes: any = { data: [] };
    let tasksRes: any = { data: [] };
    let contribsRes: any = { data: [] };
    let refsRes: any = { data: [] };
    let idChallengesRes: any = { data: [] };
    let grpChallengesRes: any = { data: [] };
    let auditLogsRes: any = { data: [] };
    let pollsRows: any[] = [];
    let plansRows: any[] = [];
    let expertsRows: any[] = [];
    const appointmentsRows: any[] = [];
    const handoffsRows: any[] = [];
    const intentsRows: any[] = [];
    const attestationsRows: any[] = [];
    let disputesRows: any[] = [];
    let outcomesRows: any[] = [];
    const portfolioRows: any[] = [];
    let knowledgeRows: any[] = [];
    const sourceCardRows: any[] = [];
    let linksRows: any[] = [];
    let eventsRows: any[] = [];
    const agentKitsRows: any[] = [];
    let announcementsRows: any[] = [];
    let inviteCodesRows: any[] = [];
    const moderationRows: any[] = [];
    let pendingCheckoutsRows: any[] = [];
    let scheduledPostsRows: any[] = [];
    let apiKeysRows: any[] = [];
    let outboundWebhooksRows: any[] = [];
    const webhookDeliveriesRows: any[] = [];
    let paymentEventsRows: any[] = [];
    const botStatesRows: any[] = [];
    const botLogsRows: any[] = [];
    const useSnapshotFastPath =
      scope === 'full' && fullSnapshotKv && typeof fullSnapshotKv === 'object' && Array.isArray(fullSnapshotKv.requests);

    if (scope === 'full' && !useSnapshotFastPath) {
      // Capped cold non-snapshot fallback (<= 38 total subrequests) to stay well below Cloudflare Workers' 50-subrequest limit
      const domainResults = await Promise.all([
        client.from('requests').select('*'),
        client.from('offers').select('*'),
        client.from('tasks').select('*'),
        client.from('contributions').select('*'),
        client.from('referrals').select('*'),
        client.from('identity_challenges').select('*'),
        client.from('group_connection_challenges').select('*'),
        client.from('audit_logs').select('*').order('timestamp', { ascending: false }).limit(250),
        safeSelect(client, 'polls'),
        safeSelect(client, 'execution_plans'),
        safeSelect(client, 'expert_profiles'),
        safeSelect(client, 'disputes'),
        safeSelect(client, 'outcomes'),
        safeSelect(client, 'knowledge_articles'),
        safeSelect(client, 'action_links'),
        safeSelect(client, 'community_events'),
        safeSelect(client, 'announcements', 'created_at', 100),
        safeSelect(client, 'invite_codes'),
        safeSelect(client, 'pending_checkouts'),
        safeSelect(client, 'scheduled_posts'),
        safeSelect(client, 'community_api_keys'),
        safeSelect(client, 'outbound_webhooks'),
        safeSelect(client, 'payment_webhook_events', 'received_at', 200)
      ]);
      [
        reqsRes,
        offersRes,
        tasksRes,
        contribsRes,
        refsRes,
        idChallengesRes,
        grpChallengesRes,
        auditLogsRes,
        pollsRows,
        plansRows,
        expertsRows,
        disputesRows,
        outcomesRows,
        knowledgeRows,
        linksRows,
        eventsRows,
        announcementsRows,
        inviteCodesRows,
        pendingCheckoutsRows,
        scheduledPostsRows,
        apiKeysRows,
        outboundWebhooksRows,
        paymentEventsRows
      ] = domainResults;
    }

    const users = (usersRes.data || []).map((u: any) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      avatar: u.avatar,
      bio: u.bio,
      platformRole: u.platform_role || 'user',
      createdAt: u.created_at,
      identities: u.identities || {},
      passport: u.passport || {},
      privacy: u.privacy || {}
    }));

    const authAccounts = (accountsRes.data || []).map((a: any) => ({
      id: a.user_id || a.id,
      email: a.email,
      passwordHash: a.password_hash || '',
      salt: a.salt || '',
      emailVerified: Boolean(a.email_verified),
      resetToken: a.password_reset_token || undefined,
      resetTokenExpiry: a.password_reset_expires_at || undefined,
      createdAt: a.created_at,
      updatedAt: a.updated_at || a.created_at
    }));

    const sessions = (sessionsRes.data || [])
      .filter((s: any) => !s.revoked_at)
      .map((s: any) => {
        const tokenHash = s.token_hash || (s.token ? hashSessionTokenForDb(s.token) : '');
        const createdAt = s.created_at || new Date().toISOString();
        return {
          id: s.id || `sess_${tokenHash.slice(0, 16)}`,
          tokenHash,
          userId: s.user_id,
          provider: s.provider || undefined,
          externalUserId: s.external_user_id || undefined,
          createdAt,
          lastActiveAt: s.last_active_at || createdAt,
          expiresAt: s.expires_at,
          absoluteExpiresAt:
            s.absolute_expires_at ||
            new Date(new Date(createdAt).getTime() + 90 * 86400000).toISOString(),
          revokedAt: s.revoked_at || undefined,
          userAgent: s.user_agent || undefined,
          ip: s.ip || undefined
        };
      });

    const communities = (commsRes.data || []).map((c: any) => ({
      id: c.id,
      slug: c.slug || c.id,
      name: c.name,
      description: c.description || c.tagline || '',
      category: c.category || 'General',
      avatar: c.avatar,
      coverImage: c.cover_image,
      ownerId: c.owner_id,
      rules: Array.isArray(c.rules) ? c.rules : ['Be respectful and transparent', 'Deliver on verified commitments'],
      welcomeMessage: c.welcome_message || '',
      branding: c.branding || undefined,
      settings: c.settings || undefined,
      contributionCategories: c.contribution_categories || [],
      discordConfig: c.discord_config || { connected: false, status: 'not_configured' },
      telegramConfig: c.telegram_config || { connected: false, status: 'not_configured' },
      connectedDiscordServers: c.connected_discord_servers || [],
      connectedTelegramGroups: c.connected_telegram_groups || [],
      createdAt: c.created_at
    }));

    const memberships = (memsRes.data || []).map((m: any) => ({
      id: m.id,
      communityId: m.community_id,
      userId: m.user_id,
      role: m.role || 'member',
      platform: m.platform || undefined,
      externalUserId: m.external_user_id || undefined,
      externalChatId: m.external_chat_id || undefined,
      status: m.status || (m.moderation_status === 'suspended' ? 'suspended' : 'verified'),
      verificationMethod: m.verification_method || 'manual',
      verifiedAt: m.verified_at || m.joined_at || undefined,
      lastVerifiedAt: m.last_verified_at || m.joined_at || undefined,
      revokedAt: m.revoked_at || undefined,
      revocationReason: m.revocation_reason || undefined,
      joinedAt: m.joined_at,
      firstMeaningfulActionAt: m.first_meaningful_action_at || undefined,
      onboardingStatus: m.onboarding_status || 'first_action_completed',
      moderationStatus: m.moderation_status || 'active',
      warningsCount: m.warnings_count ?? 0,
      moderationNote: m.moderation_note || undefined
    }));

    const mappedExternalAuthAccounts = (extAuthRows || []).map((a: any) => ({
      id: a.id,
      userId: a.user_id,
      provider: a.provider,
      providerUserId: a.provider_user_id,
      providerUsername: a.provider_username || undefined,
      providerEmail: a.provider_email || undefined,
      verifiedEmail: Boolean(a.verified_email),
      linkedAt: a.linked_at,
      lastAuthenticatedAt: a.last_authenticated_at || undefined
    }));

    const mappedCommunityConnections = (commConnsRows || []).map((c: any) => ({
      id: c.id,
      communityId: c.community_id,
      platform: c.platform,
      externalChatId: c.external_chat_id,
      externalChatName: c.external_chat_name || '',
      connectionStatus: c.connection_status || 'connected_and_verified',
      botInstalled: Boolean(c.bot_installed),
      permissionsVerified: Boolean(c.permissions_verified),
      connectedBy: c.connected_by || undefined,
      connectedAt: c.connected_at,
      lastVerifiedAt: c.last_verified_at || undefined
    }));

    const mappedExternalMemberships = (extMemsRows || []).map((em: any) => ({
      id: em.id,
      platform: em.platform,
      externalChatId: em.external_chat_id,
      externalUserId: em.external_user_id,
      communityId: em.community_id,
      userId: em.user_id || undefined,
      status: em.status || 'verified',
      verificationMethod: em.verification_method || undefined,
      lastVerifiedAt: em.last_verified_at
    }));

    const mappedMembershipEntryTickets = (entryTicketsRows || []).map((t: any) => ({
      id: t.id,
      tokenHash: t.token_hash,
      platform: t.platform,
      externalUserId: t.external_user_id,
      externalChatId: t.external_chat_id,
      communityId: t.community_id,
      userId: t.user_id || undefined,
      status: t.status || 'active',
      createdAt: t.created_at,
      expiresAt: t.expires_at,
      usedAt: t.used_at || undefined
    }));

    const mergePreferNewer = <T extends Record<string, any>>(
      snapItems: T[] | undefined,
      relItems: T[],
      tsKey: string,
      preserveKeys: string[] = []
    ): T[] => {
      const map = new Map<string, T>();
      for (const item of Array.isArray(snapItems) ? snapItems : []) {
        if (item?.id) map.set(String(item.id), item);
      }
      for (const row of relItems) {
        if (!row?.id) continue;
        const key = String(row.id);
        const prev = map.get(key);
        if (!prev) {
          map.set(key, row);
          continue;
        }
        const prevTs = Date.parse(String(prev[tsKey] || '')) || 0;
        const rowTs = Date.parse(String(row[tsKey] || '')) || 0;
        if (rowTs >= prevTs) {
          const merged: Record<string, any> = { ...row };
          for (const pk of preserveKeys) {
            if (merged[pk] === undefined && prev[pk] !== undefined) {
              merged[pk] = prev[pk];
            }
          }
          map.set(key, merged as T);
        }
      }
      return Array.from(map.values());
    };

    const mappedSubscriptions = (subsRes || []).map((s: any) => ({
      id: s.id,
      communityId: s.community_id,
      scopeKey: s.scope_key || undefined,
      scopePlatform: s.scope_platform || undefined,
      scopeExternalId: s.scope_external_id || undefined,
      scopeLabel: s.scope_label || undefined,
      tier: s.tier || 'free',
      status: s.status || 'active',
      provider: s.provider || 'whop',
      providerCustomerId: s.provider_customer_id || undefined,
      providerSubscriptionId: s.provider_subscription_id || undefined,
      providerPaymentId: s.provider_payment_id || undefined,
      providerInvoiceId: s.provider_invoice_id || undefined,
      providerCheckoutConfigId: s.provider_checkout_config_id || undefined,
      providerPlanId: s.provider_plan_id || undefined,
      lastVerifiedProviderState: s.last_verified_provider_state || undefined,
      currentPeriodStart: s.current_period_start || '',
      currentPeriodEnd: s.current_period_end || '',
      gracePeriodStart: s.grace_period_start || undefined,
      gracePeriodEnd: s.grace_period_end || undefined,
      cancelAtPeriodEnd: Boolean(s.cancel_at_period_end),
      cancelRequestedAt: s.cancel_requested_at || undefined,
      providerCanceledAt: s.provider_canceled_at || undefined,
      canceledAt: s.canceled_at || undefined,
      amountUsd: Number(s.amount_usd || 0),
      paidAmountMinorUnits: s.paid_amount_minor_units !== null && s.paid_amount_minor_units !== undefined ? Number(s.paid_amount_minor_units) : undefined,
      paidCurrency: s.paid_currency || undefined,
      currency: s.currency || '',
      billingInterval: s.billing_interval || 'unknown',
      billingType: s.billing_type || undefined,
      lastPaymentEventId: s.last_payment_event_id || undefined,
      lastPaymentAt: s.last_payment_at || undefined,
      createdAt: s.created_at,
      updatedAt: s.updated_at
    }));

    const mappedBillingWorkspaces = (billingWorkspacesRows || []).map((w: any) => ({
      id: w.id,
      ownerUserId: w.owner_user_id,
      tier: w.tier || 'free',
      status: w.status || 'active',
      provider: w.provider || 'manual',
      providerCustomerId: w.provider_customer_id || undefined,
      providerSubscriptionId: w.provider_subscription_id || undefined,
      providerPlanId: w.provider_plan_id || undefined,
      amountUsd: Number(w.amount_usd || 0),
      currency: w.currency || 'USD',
      billingInterval: w.billing_interval || 'month',
      currentPeriodStart: w.current_period_start,
      currentPeriodEnd: w.current_period_end,
      cancelAtPeriodEnd: Boolean(w.cancel_at_period_end),
      canceledAt: w.canceled_at || undefined,
      gracePeriodStart: w.grace_period_start || undefined,
      gracePeriodEnd: w.grace_period_end || undefined,
      lastPaymentEventId: w.last_payment_event_id || undefined,
      lastPaymentAt: w.last_payment_at || undefined,
      lastPaymentEventAt: w.last_payment_event_at || undefined,
      lastPaymentStatus: w.last_payment_status || undefined,
      communityMode: w.community_mode || 'unified',
      activeTelegramGroupIds: Array.isArray(w.active_telegram_group_ids) ? w.active_telegram_group_ids : [],
      activeDiscordServerIds: Array.isArray(w.active_discord_server_ids) ? w.active_discord_server_ids : [],
      createdAt: w.created_at,
      updatedAt: w.updated_at
    }));

    const mappedMamLedger = (mamLedgerRows || []).map((e: any) => ({
      id: e.id,
      workspaceId: e.workspace_id,
      ownerUserId: e.owner_user_id,
      monthKey: e.month_key,
      identityKey: e.identity_key,
      scopeKey: e.scope_key || undefined,
      userId: e.user_id || undefined,
      platform: e.platform || 'web',
      externalUserId: e.external_user_id || undefined,
      communityId: e.community_id || undefined,
      firstSeenAt: e.first_seen_at,
      lastSeenAt: e.last_seen_at
    }));

    const mappedMamWarnings = (mamWarningsRows || []).map((w: any) => ({
      id: w.id,
      workspaceId: w.workspace_id,
      monthKey: w.month_key,
      thresholdPct: w.threshold_pct === 100 ? 100 : 80,
      sentAt: w.sent_at
    }));

    const mappedNotifications = (notificationsRows || []).map((n: any) => ({
      id: n.id,
      userId: n.user_id,
      communityId: n.community_id,
      title: n.title,
      message: n.message,
      linkUrl: n.link_url || '/?tab=hub',
      type: n.type || 'event',
      read: Boolean(n.read),
      channelAttempts: n.channel_attempts || { inApp: true, discord: false, telegram: false },
      createdAt: n.created_at
    }));

    const dedupComposite = <T extends Record<string, any>>(
      items: T[],
      keyFn: (item: T) => string,
      tsKey: string
    ): T[] => {
      const map = new Map<string, T>();
      for (const item of items) {
        if (!item) continue;
        const k = keyFn(item);
        const prev = map.get(k);
        if (!prev) {
          map.set(k, item);
          continue;
        }
        const prevTs = Date.parse(String(prev[tsKey] || '')) || 0;
        const nextTs = Date.parse(String(item[tsKey] || '')) || 0;
        if (nextTs >= prevTs) map.set(k, item);
      }
      return Array.from(map.values());
    };

    const snapObj = fullSnapshotKv && typeof fullSnapshotKv === 'object' ? (fullSnapshotKv as Record<string, any>) : null;
    const mergedSubscriptions = mergePreferNewer(
      snapObj?.subscriptions,
      mappedSubscriptions,
      'updatedAt',
      [
        'scopeKey',
        'scopePlatform',
        'scopeExternalId',
        'scopeLabel',
        'providerPaymentId',
        'providerInvoiceId',
        'providerCheckoutConfigId',
        'lastVerifiedProviderState',
        'gracePeriodStart',
        'gracePeriodEnd',
        'cancelRequestedAt',
        'providerCanceledAt',
        'paidAmountMinorUnits',
        'paidCurrency',
        'billingType'
      ]
    );
    const mergedBillingWorkspaces = mergePreferNewer(
      snapObj?.billingWorkspaces,
      mappedBillingWorkspaces,
      'updatedAt',
      ['gracePeriodStart', 'gracePeriodEnd', 'lastPaymentStatus', 'lastPaymentEventAt']
    );
    const mergedMamLedger = dedupComposite(
      mergePreferNewer(snapObj?.monthlyActiveMembersLedger, mappedMamLedger, 'lastSeenAt', ['scopeKey']),
      (e) => `${e.workspaceId}:${e.monthKey}:${e.identityKey}:${e.scopeKey || ''}`,
      'lastSeenAt'
    );
    const mergedMamWarnings = dedupComposite(
      mergePreferNewer(snapObj?.monthlyActiveWarnings, mappedMamWarnings, 'sentAt'),
      (w) => `${w.workspaceId}:${w.monthKey}:${w.thresholdPct}`,
      'sentAt'
    );
    const mergedNotifications = mergePreferNewer(snapObj?.notifications, mappedNotifications, 'createdAt');

    const baseCoreState = {
      hydratedScope: scope,
      usedSnapshotFastPath: useSnapshotFastPath,
      users,
      authAccounts,
      sessions,
      sessionsLoaded: !sessionsRes.error,
      communities,
      memberships,
      externalAuthAccounts: mappedExternalAuthAccounts,
      communityConnections: mappedCommunityConnections,
      externalMemberships: mappedExternalMemberships,
      membershipEntryTickets: mappedMembershipEntryTickets,
      subscriptions: mergedSubscriptions,
      billingWorkspaces: mergedBillingWorkspaces,
      monthlyActiveMembersLedger: mergedMamLedger,
      monthlyActiveWarnings: mergedMamWarnings,
      notifications: mergedNotifications,
      dataMode: singletonKv?.dataMode || undefined,
      processedInteractionIds: Array.isArray(singletonKv?.processedInteractionIds)
        ? singletonKv.processedInteractionIds
        : undefined
    };

    if (scope === 'auth') {
      return {
        ...baseCoreState,
        usedSnapshotFastPath: Boolean(snapObj)
      };
    }

    if (useSnapshotFastPath) {
      const snap = snapObj!;
      return {
        ...baseCoreState,
        usedSnapshotFastPath: true,
        requests: Array.isArray(snap.requests) ? snap.requests : [],
        offers: Array.isArray(snap.offers) ? snap.offers : [],
        tasks: Array.isArray(snap.tasks) ? snap.tasks : [],
        contributions: Array.isArray(snap.contributions) ? snap.contributions : [],
        subscriptions: mergedSubscriptions,
        billingWorkspaces: mergedBillingWorkspaces,
        monthlyActiveMembersLedger: mergedMamLedger,
        monthlyActiveWarnings: mergedMamWarnings,
        referrals: Array.isArray(snap.referrals) ? snap.referrals : [],
        identityChallenges: Array.isArray(snap.identityChallenges) ? snap.identityChallenges : [],
        groupConnectionChallenges: Array.isArray(snap.groupConnectionChallenges) ? snap.groupConnectionChallenges : [],
        auditLogs: Array.isArray(snap.auditLogs) ? snap.auditLogs : [],
        polls: Array.isArray(snap.polls) ? snap.polls : [],
        plans: Array.isArray(snap.plans) ? snap.plans : [],
        expertProfiles: Array.isArray(snap.expertProfiles) ? snap.expertProfiles : [],
        appointments: Array.isArray(snap.appointments) ? snap.appointments : [],
        handoffs: Array.isArray(snap.handoffs) ? snap.handoffs : [],
        intents: Array.isArray(snap.intents) ? snap.intents : [],
        attestations: Array.isArray(snap.attestations) ? snap.attestations : [],
        disputes: Array.isArray(snap.disputes) ? snap.disputes : [],
        outcomes: Array.isArray(snap.outcomes) ? snap.outcomes : [],
        portfolioItems: Array.isArray(snap.portfolioItems) ? snap.portfolioItems : [],
        personalGoals: Array.isArray(snap.personalGoals) ? snap.personalGoals : [],
        savedItems: Array.isArray(snap.savedItems) ? snap.savedItems : [],
        supportTickets: Array.isArray(snap.supportTickets) ? snap.supportTickets : [],
        openProjects: Array.isArray(snap.openProjects) ? snap.openProjects : [],
        openRooms: Array.isArray(snap.openRooms) ? snap.openRooms : [],
        skillProofs: Array.isArray(snap.skillProofs) ? snap.skillProofs : [],
        skillExchangeListings: Array.isArray(snap.skillExchangeListings) ? snap.skillExchangeListings : [],
        skillExchangeMatches: Array.isArray(snap.skillExchangeMatches) ? snap.skillExchangeMatches : [],
        relayChallenges: Array.isArray(snap.relayChallenges) ? snap.relayChallenges : [],
        feedbackRequests: Array.isArray(snap.feedbackRequests) ? snap.feedbackRequests : [],
        ideaEntries: Array.isArray(snap.ideaEntries) ? snap.ideaEntries : [],
        focusSprints: Array.isArray(snap.focusSprints) ? snap.focusSprints : [],
        ownerIntegrationProposals: Array.isArray(snap.ownerIntegrationProposals) ? snap.ownerIntegrationProposals : [],
        growthEvents: Array.isArray(snap.growthEvents) ? snap.growthEvents : [],
        personalLimitsConfigs: Array.isArray(snap.personalLimitsConfigs) ? snap.personalLimitsConfigs : [],
        creditPricingConfigs: Array.isArray(snap.creditPricingConfigs) ? snap.creditPricingConfigs : [],
        personalUsageLedger: Array.isArray(snap.personalUsageLedger) ? snap.personalUsageLedger : [],
        creditTransactions: Array.isArray(snap.creditTransactions) ? snap.creditTransactions : [],
        personalBoosts: Array.isArray(snap.personalBoosts) ? snap.personalBoosts : [],
        qualifiedReferrals: Array.isArray(snap.qualifiedReferrals) ? snap.qualifiedReferrals : [],
        personalStorageFiles: Array.isArray(snap.personalStorageFiles) ? snap.personalStorageFiles : [],
        knowledge: Array.isArray(snap.knowledge) ? snap.knowledge : [],
        sourceCards: Array.isArray(snap.sourceCards) ? snap.sourceCards : [],
        links: Array.isArray(snap.links) ? snap.links : [],
        events: Array.isArray(snap.events) ? snap.events : [],
        agentKits: Array.isArray(snap.agentKits) ? snap.agentKits : [],
        notifications: mergedNotifications,
        announcements: Array.isArray(snap.announcements) ? snap.announcements : [],
        inviteCodes: Array.isArray(snap.inviteCodes) ? snap.inviteCodes : [],
        moderationActions: Array.isArray(snap.moderationActions) ? snap.moderationActions : [],
        pendingCheckouts: Array.isArray(snap.pendingCheckouts) ? snap.pendingCheckouts : [],
        scheduledPosts: Array.isArray(snap.scheduledPosts) ? snap.scheduledPosts : [],
        communityApiKeys: Array.isArray(snap.communityApiKeys) ? snap.communityApiKeys : [],
        outboundWebhooks: Array.isArray(snap.outboundWebhooks) ? snap.outboundWebhooks : [],
        webhookDeliveries: Array.isArray(snap.webhookDeliveries) ? snap.webhookDeliveries : [],
        webhookEvents: Array.isArray(snap.webhookEvents) ? snap.webhookEvents : [],
        botConversationStates: Array.isArray(snap.botConversationStates) ? snap.botConversationStates : [],
        botInteractionLogs: Array.isArray(snap.botInteractionLogs) ? snap.botInteractionLogs : [],
        experienceSettings: Array.isArray(snap.experienceSettings) ? snap.experienceSettings : [],
        dailyCheckIns: Array.isArray(snap.dailyCheckIns) ? snap.dailyCheckIns : [],
        dailyQuestCompletions: Array.isArray(snap.dailyQuestCompletions) ? snap.dailyQuestCompletions : [],
        qotdPrompts: Array.isArray(snap.qotdPrompts) ? snap.qotdPrompts : [],
        qotdResponses: Array.isArray(snap.qotdResponses) ? snap.qotdResponses : [],
        kudosRecords: Array.isArray(snap.kudosRecords) ? snap.kudosRecords : [],
        communityChallenges: Array.isArray(snap.communityChallenges) ? snap.communityChallenges : [],
        challengeParticipants: Array.isArray(snap.challengeParticipants) ? snap.challengeParticipants : [],
        communityTeams: Array.isArray(snap.communityTeams) ? snap.communityTeams : [],
        customBadges: Array.isArray(snap.customBadges) ? snap.customBadges : [],
        earnedBadges: Array.isArray(snap.earnedBadges) ? snap.earnedBadges : [],
        memberExperiencePrefs: Array.isArray(snap.memberExperiencePrefs) ? snap.memberExperiencePrefs : [],
        meetMatches: Array.isArray(snap.meetMatches) ? snap.meetMatches : []
      };
    }

    const reqCommunityMap = new Map<string, string>();
    const requests = (reqsRes.data || []).map((r: any) => {
      reqCommunityMap.set(r.id, r.community_id);
      return {
        id: r.id,
        communityId: r.community_id,
        creatorId: r.creator_id,
        title: r.title,
        description: r.description || '',
        category: r.category || 'cat_core',
        skillsRequired: r.skills_required || [],
        priority: r.priority || 'medium',
        deadline: r.deadline,
        status: r.status || 'open',
        visibility: r.visibility || 'community',
        createdAt: r.created_at,
        updatedAt: r.created_at
      };
    });

    const offers = (offersRes.data || []).map((o: any) => ({
      id: o.id,
      requestId: o.request_id,
      communityId: reqCommunityMap.get(o.request_id) || communities[0]?.id || '',
      memberId: o.specialist_id,
      proposedHelp: o.proposal || '',
      skills: Array.isArray(o.skills_offered) ? o.skills_offered : [],
      experienceDescription: 'Synced from Community OS repository',
      availability: 'Available',
      estimatedHours: 4,
      portfolioLinks: [],
      status: o.status || 'pending',
      createdAt: o.created_at
    }));

    const tasks = (tasksRes.data || []).map((t: any) => ({
      id: t.id,
      communityId: t.community_id,
      planId: t.plan_id,
      requestId: t.request_id,
      assigneeId: t.assignee_id,
      title: t.title,
      description: t.description || '',
      expectedOutput: t.description || '',
      acceptanceCriteria: 'Verified evidence submitted',
      status: t.status || 'todo',
      deadline: t.deadline,
      checklist: [],
      evidenceIds: [],
      createdAt: t.created_at
    }));

    const contributions = (contribsRes.data || []).map((cnt: any) => ({
      id: cnt.id,
      communityId: cnt.community_id,
      memberId: cnt.contributor_id,
      categoryId: 'cat_core',
      relatedTaskId: cnt.task_id,
      title: cnt.title,
      description: cnt.description || '',
      evidence:
        Array.isArray(cnt.peer_reviews) && cnt.peer_reviews.length > 0
          ? cnt.peer_reviews
          : [
              {
                id: `ev_${cnt.id}`,
                type: 'link',
                url: cnt.evidence_url,
                description: cnt.description || 'Evidence',
                submittedAt: cnt.submitted_at
              }
            ],
      reviewStatus: cnt.status || 'pending',
      firstPartyConfirmed: true,
      secondPartyConfirmed: cnt.status === 'verified',
      sharingValidity: true,
      submissionDate: cnt.submitted_at,
      createdAt: cnt.submitted_at
    }));

    const referrals = (refsRes.data || []).map((r: any) => ({
      id: r.id,
      referralCode: r.referral_code,
      communityId: r.community_id,
      referrerUserId: r.referrer_user_id,
      referredUserId: r.referred_user_id || undefined,
      targetType: r.target_type || 'community',
      targetId: r.target_id,
      clicksCount: r.clicks_count || 0,
      conversionsCount: r.conversions_count || 0,
      createdAt: r.created_at,
      lastClickedAt: r.last_clicked_at
    }));

    const identityChallenges = (idChallengesRes.data || []).map((ch: any) => ({
      id: ch.id,
      code: ch.code,
      userId: ch.user_id,
      platform: ch.platform,
      isUsed: Boolean(ch.is_used),
      createdAt: ch.created_at,
      expiresAt: ch.expires_at
    }));

    const groupConnectionChallenges = (grpChallengesRes.data || []).map((ch: any) => ({
      id: ch.id,
      code: ch.code,
      communityId: ch.community_id,
      createdBy: ch.created_by || '',
      platform: ch.platform,
      isUsed: Boolean(ch.is_used),
      createdAt: ch.created_at,
      expiresAt: ch.expires_at
    }));

    const auditLogs = (auditLogsRes.data || []).map((a: any) => ({
      id: a.id,
      communityId: a.community_id || 'all',
      actorId: a.actor_id || 'system',
      action: a.action,
      details: a.details || '',
      timestamp: a.timestamp
    }));

    return {
      ...baseCoreState,
      requests,
      offers,
      tasks,
      contributions,
      subscriptions: mappedSubscriptions,
      billingWorkspaces: mappedBillingWorkspaces,
      monthlyActiveMembersLedger: mappedMamLedger,
      monthlyActiveWarnings: mappedMamWarnings,
      referrals,
      identityChallenges,
      groupConnectionChallenges,
      auditLogs,
      polls: pollsRows.map((p: any) => ({
        id: p.id,
        communityId: p.community_id,
        creatorId: p.creator_id,
        question: p.question,
        questionAr: p.question_ar || undefined,
        alternatives: p.alternatives || [],
        status: p.status || 'open',
        winningAlternativeId: p.winning_alternative_id || undefined,
        executionPlanId: p.execution_plan_id || undefined,
        createdAt: p.created_at
      })),
      plans: plansRows.map((p: any) => ({
        id: p.id,
        communityId: p.community_id,
        sourcePollId: p.source_poll_id || '',
        title: p.title,
        agreedOutcome: p.agreed_outcome || '',
        leadOwnerId: p.lead_owner_id || '',
        deadline: p.deadline || new Date().toISOString(),
        tasks: p.tasks || [],
        status: p.status || 'draft',
        createdAt: p.created_at
      })),
      expertProfiles: expertsRows.map((e: any) => ({
        id: e.id,
        communityId: e.community_id,
        memberId: e.member_id,
        declaredSkills: e.declared_skills || [],
        verifiedSpecialties: e.verified_specialties || [],
        experienceBio: e.experience_bio || '',
        availableHoursPerWeek: e.available_hours_per_week || 2,
        assistanceCategories: e.assistance_categories || [],
        availableSlots: e.available_slots || [],
        totalConsultations: e.total_consultations || 0
      })),
      appointments: appointmentsRows.map((a: any) => ({
        id: a.id,
        communityId: a.community_id,
        expertProfileId: a.expert_profile_id,
        memberId: a.member_id,
        requestedSlot: a.requested_slot,
        topic: a.topic,
        status: a.status || 'requested',
        createdAt: a.created_at
      })),
      handoffs: handoffsRows.map((h: any) => ({
        id: h.id,
        communityId: h.community_id,
        taskId: h.task_id,
        previousOwnerId: h.previous_owner_id,
        nextOwnerId: h.next_owner_id,
        contextNotes: h.context_notes || '',
        transferredEvidence: h.transferred_evidence || [],
        accepted: Boolean(h.accepted),
        transferredAt: h.transferred_at
      })),
      intents: intentsRows.map((i: any) => ({
        id: i.id,
        communityId: i.community_id,
        memberId: i.member_id,
        intentType: i.intent_type,
        targetTitle: i.target_title || '',
        targetId: i.target_id,
        status: i.status || 'declared',
        createdAt: i.created_at
      })),
      attestations: attestationsRows.map((a: any) => ({
        id: a.id,
        communityId: a.community_id,
        relatedObjective: a.related_objective,
        partyOneId: a.party_one_id,
        partyOneConfirmed: Boolean(a.party_one_confirmed),
        partyOneStatement: a.party_one_statement || '',
        partyTwoId: a.party_two_id,
        partyTwoConfirmed: Boolean(a.party_two_confirmed),
        partyTwoStatement: a.party_two_statement || '',
        evidenceLinks: a.evidence_links || [],
        status: a.status || 'pending',
        resolutionNotes: a.resolution_notes || undefined,
        createdAt: a.created_at
      })),
      disputes: disputesRows.map((d: any) => ({
        id: d.id,
        communityId: d.community_id,
        contributionId: d.contribution_id,
        filedById: d.filed_by_id,
        reason: d.reason,
        evidenceLinks: d.evidence_links || [],
        assignedReviewerId: d.assigned_reviewer_id || undefined,
        status: d.status || 'open',
        resolutionNotes: d.resolution_notes || undefined,
        auditTrail: d.audit_trail || [],
        createdAt: d.created_at
      })),
      outcomes: outcomesRows.map((o: any) => ({
        id: o.id,
        communityId: o.community_id,
        objective: o.objective,
        participatingMemberIds: o.participating_member_ids || [],
        deliveredResult: o.delivered_result,
        confirmationStatus: o.confirmation_status || 'pending',
        evidenceUrls: o.evidence_urls || [],
        date: o.date,
        shareable: Boolean(o.shareable)
      })),
      portfolioItems: portfolioRows.map((p: any) => ({
        id: p.id,
        userId: p.user_id,
        outcomeRecordId: p.outcome_record_id,
        title: p.title,
        roleDescription: p.role_description || '',
        communityName: p.community_name || '',
        featured: Boolean(p.featured),
        isPublic: p.is_public !== false
      })),
      knowledge: knowledgeRows.map((k: any) => ({
        id: k.id,
        communityId: k.community_id,
        title: k.title,
        titleAr: k.title_ar || undefined,
        content: k.content,
        category: k.category || 'General',
        authorId: k.author_id,
        createdAt: k.created_at,
        lastReviewedDate: k.last_reviewed_date,
        reviewDueIntervalDays: k.review_due_interval_days || 30,
        version: k.version || 1,
        status: k.status || 'current',
        sources: k.sources || [],
        supersededById: k.superseded_by_id || undefined
      })),
      sourceCards: sourceCardRows.map((s: any) => ({
        id: s.id,
        communityId: s.community_id,
        factualClaim: s.factual_claim,
        primarySource: s.primary_source,
        sourceContext: s.source_context || '',
        reviewerId: s.reviewer_id,
        reviewedDate: s.reviewed_date,
        uncertaintyNotes: s.uncertainty_notes || undefined,
        isCurrent: s.is_current !== false
      })),
      links: linksRows.map((l: any) => ({
        id: l.id,
        communityId: l.community_id,
        linkType: l.link_type,
        slug: l.slug,
        title: l.title,
        description: l.description || '',
        targetEntityId: l.target_entity_id || undefined,
        audience: l.audience || 'public',
        requiredRole: l.required_role || undefined,
        expiresAt: l.expires_at || undefined,
        maxUses: l.max_uses ?? undefined,
        isRevoked: Boolean(l.is_revoked),
        referralCode: l.referral_code || undefined,
        stats: l.stats || { visits: 0, starts: 0, submissions: 0, completions: 0, verifiedOutcomes: 0 },
        createdAt: l.created_at
      })),
      events: eventsRows.map((e: any) => ({
        id: e.id,
        communityId: e.community_id,
        title: e.title,
        description: e.description || '',
        date: e.date,
        location: e.location || '',
        rsvps: e.rsvps || [],
        confirmedAttendees: e.confirmed_attendees || []
      })),
      agentKits: agentKitsRows.map((k: any) => ({
        id: k.id,
        communityId: k.community_id,
        name: k.name,
        nameAr: k.name_ar || undefined,
        trigger: k.trigger_event,
        conditions: k.conditions || '',
        allowedActions: k.allowed_actions || [],
        requiresHumanApproval: Boolean(k.requires_human_approval),
        status: k.status || 'active',
        executionCount: k.execution_count || 0,
        lastExecutedAt: k.last_executed_at || undefined,
        actionLog: k.action_log || []
      })),
      notifications: mappedNotifications,
      announcements: announcementsRows.map((a: any) => ({
        id: a.id,
        communityId: a.community_id,
        authorId: a.author_id,
        title: a.title,
        message: a.message,
        category: a.category || 'update',
        pinned: Boolean(a.pinned),
        channels: a.channels || { inApp: true, discord: false, telegram: false },
        deliveryStatus: a.delivery_status || { inApp: 'sent', discord: 'skipped_not_configured', telegram: 'skipped_not_configured' },
        createdAt: a.created_at
      })),
      inviteCodes: inviteCodesRows.map((i: any) => ({
        id: i.id,
        communityId: i.community_id,
        code: i.code,
        createdBy: i.created_by,
        roleAssigned: i.role_assigned || 'member',
        maxUses: i.max_uses || 1,
        usesCount: i.uses_count || 0,
        expiresAt: i.expires_at || undefined,
        isRevoked: Boolean(i.is_revoked),
        requireGroupVerification: Boolean(i.require_group_verification),
        createdAt: i.created_at
      })),
      moderationActions: moderationRows.map((m: any) => ({
        id: m.id,
        communityId: m.community_id,
        targetUserId: m.target_user_id,
        actorId: m.actor_id,
        action: m.action,
        reason: m.reason || '',
        createdAt: m.created_at
      })),
      pendingCheckouts: pendingCheckoutsRows.map((p: any) => {
        let inferredScopeKey: string | undefined = p.scope_key || undefined;
        if (!inferredScopeKey && typeof p.checkout_url === 'string') {
          try {
            const parsedUrl = new URL(p.checkout_url);
            const rawSk = parsedUrl.searchParams.get('custom_scope_key') || '';
            if (rawSk) inferredScopeKey = rawSk;
          } catch {
            inferredScopeKey = undefined;
          }
        }
        const inferredPlatform: 'community' | 'discord' | 'telegram' =
          p.scope_platform ||
          (inferredScopeKey?.startsWith('discord:')
            ? 'discord'
            : inferredScopeKey?.startsWith('telegram:')
              ? 'telegram'
              : 'community');
        const inferredExternalId: string | undefined =
          p.scope_external_id ||
          (inferredScopeKey?.startsWith('discord:')
            ? inferredScopeKey.slice('discord:'.length)
            : inferredScopeKey?.startsWith('telegram:')
              ? inferredScopeKey.slice('telegram:'.length)
              : undefined);
        return {
          id: p.id,
          communityId: p.community_id,
          scopeKey: inferredScopeKey,
          scopePlatform: inferredPlatform,
          scopeExternalId: inferredExternalId,
          billingWorkspaceId: p.billing_workspace_id || undefined,
          ownerUserId: p.owner_user_id || undefined,
          userId: p.user_id,
          planId: p.plan_id,
          provider: p.provider || 'whop',
          checkoutUrl: p.checkout_url,
          whopCheckoutConfigId: p.whop_checkout_config_id || undefined,
          status: p.status || 'pending',
          invalidatedReason: p.invalidated_reason || undefined,
          createdAt: p.created_at,
          expiresAt: p.expires_at,
          completedAt: p.completed_at || undefined
        };
      }),
      scheduledPosts: scheduledPostsRows.map((p: any) => ({
        id: p.id,
        communityId: p.community_id,
        scopeKey: p.scope_key || undefined,
        authorId: p.author_id,
        title: p.title,
        message: p.message,
        channels: p.channels || { inApp: true, discord: false, telegram: false },
        scheduledFor: p.scheduled_for,
        status: p.status || 'scheduled',
        processingStartedAt: p.processing_started_at || undefined,
        claimId: p.claim_id || undefined,
        attempts: typeof p.attempts === 'number' && Number.isFinite(p.attempts) ? p.attempts : undefined,
        maxAttempts: typeof p.max_attempts === 'number' && Number.isFinite(p.max_attempts) ? p.max_attempts : undefined,
        nextRetryAt: p.next_retry_at || undefined,
        deliveryStatus: p.delivery_status || undefined,
        publishedAt: p.published_at || undefined,
        error: p.error || undefined,
        createdAt: p.created_at
      })),
      communityApiKeys: apiKeysRows.map((k: any) => ({
        id: k.id,
        communityId: k.community_id,
        scopeKey: k.scope_key || undefined,
        name: k.name,
        keyPrefix: k.key_prefix,
        keyHash: k.key_hash,
        scopes: k.scopes || ['read'],
        createdBy: k.created_by,
        createdAt: k.created_at,
        lastUsedAt: k.last_used_at || undefined,
        revokedAt: k.revoked_at || undefined
      })),
      outboundWebhooks: outboundWebhooksRows.map((w: any) => ({
        id: w.id,
        communityId: w.community_id,
        scopeKey: w.scope_key || undefined,
        name: w.name,
        url: w.url,
        secretHash: w.secret_hash,
        events: w.events || [],
        active: Boolean(w.active),
        createdBy: w.created_by,
        createdAt: w.created_at,
        lastTriggeredAt: w.last_triggered_at || undefined
      })),
      webhookDeliveries: webhookDeliveriesRows.map((d: any) => ({
        id: d.id,
        webhookId: d.webhook_id,
        communityId: d.community_id,
        eventType: d.event_type,
        statusCode: d.status_code ?? undefined,
        success: Boolean(d.success),
        error: d.error || undefined,
        deliveredAt: d.delivered_at
      })),
      webhookEvents: paymentEventsRows.map((e: any) => ({
        id: e.id,
        provider: e.provider || 'whop',
        eventId: e.event_id,
        eventType: e.event_type,
        communityId: e.community_id || undefined,
        scopeKey: e.scope_key || undefined,
        providerSubscriptionId: e.provider_subscription_id || undefined,
        providerPaymentId: e.provider_payment_id || undefined,
        providerInvoiceId: e.provider_invoice_id || undefined,
        providerRefundId: e.provider_refund_id || undefined,
        providerDisputeId: e.provider_dispute_id || undefined,
        providerCheckoutConfigId: e.provider_checkout_config_id || undefined,
        amountMinorUnits: e.amount_minor_units !== null && e.amount_minor_units !== undefined ? Number(e.amount_minor_units) : undefined,
        currencyDecimals: e.currency_decimals !== null && e.currency_decimals !== undefined ? Number(e.currency_decimals) : undefined,
        amountUsd: e.amount_usd !== null && e.amount_usd !== undefined ? Number(e.amount_usd) : undefined,
        currency: e.currency || undefined,
        paymentStatus: e.payment_status || undefined,
        payload: e.payload || {},
        processed: Boolean(e.processed),
        processedAt: e.processed_at || undefined,
        error: e.error || undefined,
        receivedAt: e.received_at
      })),
      botConversationStates: botStatesRows.map((s: any) => ({
        id: s.id,
        platform: s.platform,
        externalUserId: s.external_user_id,
        chatId: s.chat_id,
        communityId: s.community_id || undefined,
        flow: s.flow,
        step: s.step,
        payload: s.payload || {},
        createdAt: s.created_at,
        updatedAt: s.updated_at,
        expiresAt: s.expires_at
      })),
      botInteractionLogs: botLogsRows.map((l: any) => ({
        id: l.id,
        platform: l.platform,
        communityId: l.community_id || undefined,
        externalUserId: l.external_user_id || undefined,
        userId: l.user_id || undefined,
        chatId: l.chat_id || undefined,
        interactionType: l.interaction_type || 'command',
        actionName: l.action_name || 'unknown',
        status: l.status || 'ok',
        errorMessage: l.error_message || undefined,
        latencyMs: l.latency_ms ?? undefined,
        metadata: l.metadata || {},
        createdAt: l.created_at
      }))
    };
  } catch (err: any) {
    console.error('[Supabase Hydrate Exception]:', err.message);
    return null;
  }
}
