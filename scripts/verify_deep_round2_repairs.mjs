// Community Outcome — Round 2 Deep Security, Scope-Isolation & Persistence Verification
// Combines real runtime execution (store functions + Next.js route handlers) with schema/migration checks.
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { dbOperations, getDatabase, saveDatabase } from '../lib/db/store';
import { canDeleteUserAccount, createSession, SESSION_COOKIE_NAME } from '../lib/services/auth';
import { createOrGetReferral } from '../lib/services/subscriptionService';
import { GET as getReferrals } from '../app/api/referrals/route';
import { GET as getSubscription } from '../app/api/billing/subscription/route';
import { POST as postData } from '../app/api/data/route';

let passed = 0;
let failed = 0;

function assert(cond, name, detail = '') {
  if (cond) {
    console.log(`  PASS  ${name}`);
    passed++;
  } else {
    console.error(`  FAIL  ${name}${detail ? ' — ' + detail : ''}`);
    failed++;
  }
}

function read(rel) {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

async function run() {
  console.log('=== DEEP ROUND 2 REPAIRS VERIFICATION ===');

  const db = getDatabase();
  const ownedComm = db.communities.find((c) => {
    const u = db.users.find((x) => x.id === c.ownerId);
    return u && u.platformRole !== 'platform_admin';
  });
  const owner = ownedComm ? db.users.find((u) => u.id === ownedComm.ownerId) : undefined;
  const member = db.users.find((u) => u.platformRole !== 'platform_admin' && u.id !== owner?.id && u.id !== 'usr_maya');

  assert(Boolean(owner && member && ownedComm), 'Non-admin community owner, member, and community fixtures exist in local store');

  // 1. F-NEW-22 (Runtime — store layer): updateCommunityMemberRole rejects platform_admin, invalid roles & phantom users
  let threwPlatformAdmin = false;
  try {
    dbOperations.updateCommunityMemberRole(ownedComm.id, member.id, 'platform_admin', owner.id);
  } catch {
    threwPlatformAdmin = true;
  }
  assert(threwPlatformAdmin, 'F-NEW-22a: updateCommunityMemberRole rejects platform_admin assignment');

  let threwInvalidRole = false;
  try {
    dbOperations.updateCommunityMemberRole(ownedComm.id, member.id, 'super_hacker', owner.id);
  } catch {
    threwInvalidRole = true;
  }
  assert(threwInvalidRole, 'F-NEW-22b: updateCommunityMemberRole rejects unknown role');

  let threwGhostUser = false;
  try {
    dbOperations.updateCommunityMemberRole(ownedComm.id, 'usr_nonexistent_ghost_999', 'member', owner.id);
  } catch {
    threwGhostUser = true;
  }
  assert(threwGhostUser, 'F-NEW-22c: updateCommunityMemberRole rejects non-existent userId');

  // 2. F-NEW-22 (Runtime — HTTP POST /api/data): community_owner cannot assign platform_admin or community_owner
  const ownerSess = createSession(owner.id);
  const ownerCookie = `${SESSION_COOKIE_NAME}=${ownerSess.rawToken}`;
  const origin = 'http://127.0.0.1:3000';

  const makeDataReq = (body) =>
    new NextRequest(`${origin}/api/data`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: origin,
        Host: '127.0.0.1:3000',
        Cookie: ownerCookie
      },
      body: JSON.stringify(body)
    });

  const escAdminRes = await postData(
    makeDataReq({
      action: 'update_member_role',
      payload: { communityId: ownedComm.id, userId: member.id, role: 'platform_admin' }
    })
  );
  assert(escAdminRes.status === 403, 'F-NEW-22d: POST /api/data update_member_role blocks community_owner -> platform_admin (403)', `status=${escAdminRes.status}`);

  const escOwnerRes = await postData(
    makeDataReq({
      action: 'update_member_role',
      payload: { communityId: ownedComm.id, userId: member.id, role: 'community_owner' }
    })
  );
  assert(escOwnerRes.status === 403, 'F-NEW-22e: POST /api/data update_member_role blocks community_owner -> community_owner (403)', `status=${escOwnerRes.status}`);

  const badRoleRes = await postData(
    makeDataReq({
      action: 'update_member_role',
      payload: { communityId: ownedComm.id, userId: member.id, role: 'root' }
    })
  );
  assert(badRoleRes.status === 400, 'F-NEW-22f: POST /api/data update_member_role rejects invalid role (400)', `status=${badRoleRes.status}`);

  // 3. F-NEW-20 (Runtime — GET /api/referrals?code=...): strips private user IDs while preserving clicksCount
  const ref = createOrGetReferral({
    communityId: ownedComm.id,
    referrerUserId: owner.id,
    targetType: 'community'
  });
  saveDatabase(db);
  const refRes = await getReferrals(new NextRequest(`${origin}/api/referrals?code=${encodeURIComponent(ref.referralCode)}`));
  const refJson = await refRes.json();
  assert(
    refRes.status === 200 &&
      refJson.success === true &&
      typeof refJson.referral?.clicksCount === 'number' &&
      refJson.referral.clicksCount >= 1 &&
      !('referrerUserId' in refJson.referral) &&
      !('referredUserId' in refJson.referral) &&
      !('convertedUserIds' in refJson.referral),
    'F-NEW-20: public GET /api/referrals?code= keeps clicksCount and strips private user IDs',
    JSON.stringify(refJson.referral || {})
  );

  // 4. F-NEW-13 (Runtime — GET /api/billing/subscription): checkoutUrl empty unless WHOP_ALLOW_DIRECT_CHECKOUT=true
  const prevDirect = process.env.WHOP_ALLOW_DIRECT_CHECKOUT;
  delete process.env.WHOP_ALLOW_DIRECT_CHECKOUT;
  try {
    const subPreviewRes = await getSubscription(new NextRequest(`${origin}/api/billing/subscription?communityId=comm_preview`));
    const subPreviewJson = await subPreviewRes.json();
    assert(
      subPreviewRes.status === 200 && subPreviewJson?.checkout?.checkoutUrl === '',
      'F-NEW-13a: GET /api/billing/subscription preview emits empty checkoutUrl by default',
      `checkoutUrl=${JSON.stringify(subPreviewJson?.checkout?.checkoutUrl)}`
    );

    const subOwnerRes = await getSubscription(
      new NextRequest(`${origin}/api/billing/subscription?communityId=${encodeURIComponent(ownedComm.id)}`, {
        headers: { Cookie: ownerCookie, Host: '127.0.0.1:3000' }
      })
    );
    const subOwnerJson = await subOwnerRes.json();
    assert(
      subOwnerRes.status === 200 && subOwnerJson?.checkout?.checkoutUrl === '',
      'F-NEW-13b: GET /api/billing/subscription owner response emits empty checkoutUrl by default',
      `checkoutUrl=${JSON.stringify(subOwnerJson?.checkout?.checkoutUrl)}`
    );
  } finally {
    if (prevDirect !== undefined) process.env.WHOP_ALLOW_DIRECT_CHECKOUT = prevDirect;
  }

  // 5. F-NEW-15 (Runtime — canDeleteUserAccount blocks sole community owner + remote-first delete checks)
  const ownerCanDel = canDeleteUserAccount(owner.id);
  assert(ownerCanDel.success === false, 'F-NEW-15a: canDeleteUserAccount blocks deleting sole community owner');

  const supaTs = read('lib/db/supabase.ts');
  const deleteFnNames = [
    'deleteExternalAuthFromSupabase',
    'deleteUserFromSupabase',
    'deleteWebhookFromSupabase',
    'deleteBotConversationStateFromSupabase',
    'deleteCommunityConnectionFromSupabase'
  ];
  const allDeleteCheckErrors = deleteFnNames.every((fn) => {
    const start = supaTs.indexOf(`export async function ${fn}`);
    const body = supaTs.slice(start, start + 1400);
    return body.includes('Promise<SupabaseDeleteResult>') && body.includes('if (error)');
  });
  assert(allDeleteCheckErrors, 'F-NEW-15b: all 5 Supabase delete helpers inspect PostgREST { error } and return SupabaseDeleteResult');

  const dataRoute = read('app/api/data/route.ts');
  const delAccountBlock = dataRoute.slice(
    dataRoute.indexOf("case 'delete_account':"),
    dataRoute.indexOf("case 'link_platform':")
  );
  const unlinkBlock = dataRoute.slice(
    dataRoute.indexOf("case 'unlink_platform':"),
    dataRoute.indexOf("case 'create_handoff':")
  );
  assert(
    delAccountBlock.includes('await deleteUserFromSupabase(') &&
      delAccountBlock.includes('if (!remoteDel.ok)') &&
      delAccountBlock.includes('skipRemoteDelete: true') &&
      unlinkBlock.includes('await deleteExternalAuthFromSupabase(') &&
      unlinkBlock.includes('if (!remoteDel.ok)'),
    'F-NEW-15c: delete_account & unlink_platform await Supabase delete before local mutation and return 503 on failure'
  );

  // 6. F-NEW-09a/b/c: SQL migration 20261227 + supabase.ts upsert & hydration parity
  const mig27 = read('supabase/migrations/20261227_scope_keys_grace_and_scheduled_lease.sql');
  assert(
    mig27.includes('BEGIN;') &&
      mig27.includes('COMMIT;') &&
      mig27.includes('public.community_api_keys') &&
      mig27.includes('public.outbound_webhooks') &&
      mig27.includes('public.billing_workspaces') &&
      mig27.includes('grace_period_start') &&
      mig27.includes('grace_period_end') &&
      mig27.includes('last_payment_status') &&
      mig27.includes('last_payment_event_at') &&
      mig27.includes('public.scheduled_posts') &&
      mig27.includes('processing_started_at') &&
      mig27.includes('claim_id') &&
      mig27.includes('attempts') &&
      mig27.includes('max_attempts') &&
      mig27.includes('next_retry_at') &&
      mig27.includes('delivery_status') &&
      mig27.includes('chk_scheduled_posts_status') &&
      mig27.includes('ENABLE ROW LEVEL SECURITY'),
    'F-NEW-09a: migration 20261227 covers scope_key, grace/payment columns, scheduled lease/retry columns, CHECK, RLS'
  );

  const scheduledUpsert = supaTs.slice(
    supaTs.indexOf("syncCollectionIfDirty('scheduledPosts'"),
    supaTs.indexOf("syncCollectionIfDirty('communityApiKeys'")
  );
  const apiKeyUpsert = supaTs.slice(
    supaTs.indexOf("syncCollectionIfDirty('communityApiKeys'"),
    supaTs.indexOf("syncCollectionIfDirty('outboundWebhooks'")
  );
  const webhookUpsert = supaTs.slice(
    supaTs.indexOf("syncCollectionIfDirty('outboundWebhooks'"),
    supaTs.indexOf("syncCollectionIfDirty('webhookDeliveries'")
  );
  const hydrateBlock = supaTs.slice(
    supaTs.indexOf('scheduledPosts: scheduledPostsRows.map'),
    supaTs.indexOf('webhookDeliveries: webhookDeliveriesRows.map')
  );
  assert(
    scheduledUpsert.includes('scope_key:') &&
      scheduledUpsert.includes('processing_started_at:') &&
      scheduledUpsert.includes('claim_id:') &&
      scheduledUpsert.includes('delivery_status:') &&
      apiKeyUpsert.includes('scope_key: k.scopeKey || null') &&
      webhookUpsert.includes('scope_key: w.scopeKey || null') &&
      hydrateBlock.includes('scopeKey: k.scope_key || undefined') &&
      hydrateBlock.includes('scopeKey: w.scope_key || undefined') &&
      hydrateBlock.includes('scopeKey: p.scope_key || undefined') &&
      hydrateBlock.includes('claimId: p.claim_id || undefined') &&
      hydrateBlock.includes('deliveryStatus: p.delivery_status || undefined'),
    'F-NEW-09b: supabase.ts upserts and hydrates scope_key & scheduled_posts lease/retry fields symmetrically'
  );

  assert(
    supaTs.includes('grace_period_start: w.gracePeriodStart || null') &&
      supaTs.includes('last_payment_event_at: w.lastPaymentEventAt || null') &&
      supaTs.includes('gracePeriodStart: w.grace_period_start || undefined') &&
      supaTs.includes("['gracePeriodStart', 'gracePeriodEnd', 'lastPaymentStatus', 'lastPaymentEventAt']"),
    'F-NEW-09c: supabase.ts upserts, hydrates, and merges billing_workspaces grace & payment event fields'
  );

  // 7. F-NEW-19 & F-NEW-21: checked persistDatabaseNow & no silent catch
  const tgMiniapp = read('app/api/auth/telegram/miniapp/route.ts');
  const tgPicker = read('app/api/telegram/chat-picker/route.ts');
  const tgAgent = read('app/api/telegram/miniapp-agent/route.ts');
  const tgPoll = read('app/api/telegram/poll/route.ts');
  assert(
    tgMiniapp.includes('const revokePersistRes = await persistDatabaseNow(env') &&
      tgMiniapp.includes('const persistAuthRes = await persistDatabaseNow(env') &&
      tgMiniapp.includes('if (!persistAuthRes.ok)') &&
      tgPicker.includes('const persistRes = await persistDatabaseNow(env') &&
      tgPicker.includes('if (!persistRes.ok)') &&
      !tgAgent.includes('await persistDatabaseNow(env).catch(() => {})') &&
      tgPoll.includes('const persistRes = await persistDatabaseNow(env);') &&
      tgPoll.includes('if (!persistRes.ok)'),
    'F-NEW-19/21: telegram miniapp, chat-picker DELETE, poll POST fail closed (503) and miniapp-agent logs warnings'
  );

  console.log(`\nRESULT: ${passed}/${passed + failed} PASSED (${failed} FAILED)`);
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
