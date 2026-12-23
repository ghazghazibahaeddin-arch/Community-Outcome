// Community OS — Whop Billing Verification & Idempotent Webhook Processor
// Strict Standard Webhooks v1,<b64> Signature Checks, Owner/Plan Correlation & Paid-Through Lifecycle
import crypto from 'crypto';
import { PaymentProvider, PaymentStatus, PlanTier, SubscriptionStatus } from '@/lib/types';
import { applySubscriptionUpdate, downgradeToFree, getCommunitySubscription } from './subscriptionService';
import { dbOperations, getDatabase, saveDatabase } from '@/lib/db/store';
import { getWhopProPlanId } from '@/lib/plans';
import { getRuntimeEnv, CloudflareEnv } from '../env';

export interface WebhookVerificationResult {
  valid: boolean;
  provider: PaymentProvider;
  eventType?: string;
  eventId?: string;
  communityId?: string;
  scopeKey?: string;
  billingWorkspaceId?: string;
  ownerUserId?: string;
  checkoutId?: string;
  planId?: string;
  tier?: PlanTier;
  status?: SubscriptionStatus;
  cancelAtPeriodEnd?: boolean;
  providerSubscriptionId?: string;
  providerCustomerId?: string;
  periodStart?: string;
  periodEnd?: string;
  amountUsd?: number;
  currency?: string;
  eventTimestamp?: string;
  paymentStatus?: PaymentStatus;
  error?: string;
  statusCode?: number;
  rawPayload?: any;
}

const PRO_ACTIVE_ACTIONS = new Set([
  'membership.went_valid',
  'membership.activated',
  'membership.renewed',
  'payment.succeeded',
  'invoice.paid',
  'subscription.created',
  'subscription.activated',
  'subscription.renewed'
]);

const CANCEL_AT_PERIOD_END_ACTIONS = new Set([
  'membership.cancel_at_period_end_changed',
  'membership.updated'
]);

const IMMEDIATE_DOWNGRADE_ACTIONS = new Set([
  'membership.went_invalid',
  'membership.deactivated',
  'membership.expired',
  'subscription.terminated',
  'payment.refunded',
  'refund.created',
  'charge.disputed',
  'dispute.created'
]);

const CANCELED_ACTIONS = new Set([
  'membership.canceled',
  'membership.cancelled',
  'subscription.canceled',
  'subscription.cancelled'
]);

const PAST_DUE_ACTIONS = new Set(['payment.failed', 'invoice.payment_failed', 'invoice.past_due']);

function decodeWhopSigningKeys(secret: string): Buffer[] {
  const trimmed = secret.trim();
  const keys: Buffer[] = [];
  if (trimmed.startsWith('whsec_') || trimmed.startsWith('ws_')) {
    const rawPart = trimmed.replace(/^(whsec_|ws_)/, '');
    try {
      const b64Buf = Buffer.from(rawPart, 'base64');
      if (b64Buf.length > 0) keys.push(b64Buf);
    } catch {
      // ignore invalid base64
    }
  }
  keys.push(Buffer.from(trimmed, 'utf8'));
  return keys;
}

function timingSafeCompareBuffers(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

function toIsoIfValid(val: unknown): string | undefined {
  if (!val) return undefined;
  if (typeof val === 'number') {
    const ms = val > 1e12 ? val : val * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  if (typeof val === 'string') {
    const num = Number(val);
    if (Number.isFinite(num) && /^\d+(\.\d+)?$/.test(val.trim())) {
      const ms = num > 1e12 ? num : num * 1000;
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
    }
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }
  return undefined;
}

/**
 * Verify Whop Webhook Signature (Standard Webhooks v1,<base64> + legacy sha256=<hex>)
 */
export function verifyWhopWebhook(
  rawBody: string,
  headers: Headers | Record<string, string | null>,
  explicitEnv?: CloudflareEnv
): WebhookVerificationResult {
  const getHeader = (name: string): string | null => {
    if (typeof (headers as any).get === 'function') {
      return (headers as Headers).get(name);
    }
    const rec = headers as Record<string, string | null>;
    return rec[name.toLowerCase()] || rec[name] || null;
  };

  const env = getRuntimeEnv(explicitEnv);
  const signature = getHeader('webhook-signature') || getHeader('x-whop-signature');
  const webhookId = getHeader('webhook-id') || getHeader('x-whop-event-id');
  const timestamp = getHeader('webhook-timestamp') || getHeader('x-whop-timestamp');
  const secret = env.WHOP_WEBHOOK_SECRET;

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return { valid: false, provider: 'whop', statusCode: 400, error: 'Invalid JSON payload' };
  }

  // Fail closed in production whenever WHOP_WEBHOOK_SECRET is not configured
  if (env.NODE_ENV === 'production' && !secret) {
    return {
      valid: false,
      provider: 'whop',
      statusCode: 503,
      error: 'WHOP_WEBHOOK_SECRET is not configured in production environment'
    };
  }

  if (secret) {
    if (!signature) {
      return { valid: false, provider: 'whop', statusCode: 401, error: 'Missing webhook-signature header' };
    }
    if (!timestamp) {
      return { valid: false, provider: 'whop', statusCode: 401, error: 'Missing webhook-timestamp header' };
    }

    const eventTime = Number(timestamp);
    const currentTime = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(eventTime) || Math.abs(currentTime - eventTime) > 300) {
      return { valid: false, provider: 'whop', statusCode: 401, error: 'Webhook timestamp invalid or expired (>5 min)' };
    }

    const signingKeys = decodeWhopSigningKeys(secret);
    const tokens = signature
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);

    let verified = false;
    const stdSignedPayload = webhookId ? `${webhookId}.${timestamp}.${rawBody}` : `${timestamp}.${rawBody}`;

    for (const token of tokens) {
      if (token.startsWith('v1,')) {
        const providedB64 = token.slice(3).trim();
        let providedBuf: Buffer;
        try {
          providedBuf = Buffer.from(providedB64, 'base64');
        } catch {
          continue;
        }
        for (const keyBuf of signingKeys) {
          const expectedBuf = crypto.createHmac('sha256', keyBuf).update(stdSignedPayload).digest();
          if (timingSafeCompareBuffers(providedBuf, expectedBuf)) {
            verified = true;
            break;
          }
          if (webhookId) {
            const altBuf = crypto.createHmac('sha256', keyBuf).update(`${timestamp}.${rawBody}`).digest();
            if (timingSafeCompareBuffers(providedBuf, altBuf)) {
              verified = true;
              break;
            }
          }
        }
        if (verified) break;
      }
    }

    if (!verified) {
      const legacyPayload = `${timestamp}.${rawBody}`;
      for (const token of tokens) {
        const cleanHex = token.replace(/^sha256=/i, '').trim();
        if (!/^[0-9a-fA-F]{64}$/.test(cleanHex)) continue;
        const providedHexBuf = Buffer.from(cleanHex, 'hex');
        for (const keyBuf of signingKeys) {
          const expectedHex = crypto.createHmac('sha256', keyBuf).update(legacyPayload).digest();
          if (timingSafeCompareBuffers(providedHexBuf, expectedHex)) {
            verified = true;
            break;
          }
        }
        if (verified) break;
      }
    }

    if (!verified) {
      return { valid: false, provider: 'whop', statusCode: 401, error: 'Invalid Whop webhook HMAC signature' };
    }
  }

  const action = String(payload.action || payload.type || payload.event || '').trim().toLowerCase();
  if (!action) {
    return { valid: false, provider: 'whop', statusCode: 400, error: 'Missing Whop webhook event action' };
  }

  const periodStart = toIsoIfValid(
    payload.data?.renewal_period_start || payload.data?.current_period_start || payload.data?.created_at
  );
  const periodEnd = toIsoIfValid(
    payload.data?.renewal_period_end || payload.data?.current_period_end || payload.data?.expires_at
  );
  const cancelAtEndFlag = Boolean(payload.data?.cancel_at_period_end);

  let tier: PlanTier;
  let status: SubscriptionStatus;
  let cancelAtPeriodEnd = false;

  if (PRO_ACTIVE_ACTIONS.has(action)) {
    tier = 'pro';
    status = 'active';
  } else if (CANCEL_AT_PERIOD_END_ACTIONS.has(action)) {
    const payloadStatus = String(payload.data?.status || '').trim().toLowerCase();
    const payloadValid = payload.data?.valid;
    if (cancelAtEndFlag) {
      tier = periodEnd && new Date(periodEnd) > new Date() ? 'pro' : 'free';
      status = 'canceled';
      cancelAtPeriodEnd = true;
    } else if (payloadStatus === 'past_due') {
      tier = 'pro';
      status = 'past_due';
      cancelAtPeriodEnd = false;
    } else if (
      payloadValid === false ||
      ['expired', 'canceled', 'cancelled', 'invalid', 'completed', 'terminated'].includes(payloadStatus)
    ) {
      tier = 'free';
      status = 'canceled';
      cancelAtPeriodEnd = false;
    } else if (payloadValid === true || payloadStatus === 'active' || payloadStatus === 'trialing') {
      tier = 'pro';
      status = 'active';
      cancelAtPeriodEnd = false;
    } else {
      return {
        valid: false,
        provider: 'whop',
        statusCode: 400,
        error: `Unverified Whop membership update status: ${payloadStatus || 'unknown'}`
      };
    }
  } else if (CANCELED_ACTIONS.has(action)) {
    // Paid-through cancellation stays Pro until currentPeriodEnd unless period already ended or immediate revocation
    const stillInPaidPeriod =
      cancelAtEndFlag || (Boolean(periodEnd) && new Date(periodEnd!) > new Date() && payload.data?.immediate !== true);
    tier = stillInPaidPeriod ? 'pro' : 'free';
    status = 'canceled';
    cancelAtPeriodEnd = stillInPaidPeriod;
  } else if (IMMEDIATE_DOWNGRADE_ACTIONS.has(action)) {
    tier = 'free';
    status = 'canceled';
    cancelAtPeriodEnd = false;
  } else if (PAST_DUE_ACTIONS.has(action)) {
    // Failed payment must NEVER activate Pro on an unpaid workspace!
    tier = 'free';
    status = 'past_due';
  } else {
    return { valid: false, provider: 'whop', statusCode: 400, error: `Unsupported Whop event action: ${action}` };
  }

  const expectedPlanId = getWhopProPlanId(env);
  const payloadPlanId: string | undefined =
    payload.data?.plan_id ||
    payload.data?.plan?.id ||
    payload.data?.variant_id ||
    payload.plan_id ||
    payload.plan?.id ||
    undefined;

  if (payloadPlanId && expectedPlanId && payloadPlanId !== expectedPlanId) {
    return {
      valid: false,
      provider: 'whop',
      statusCode: 422,
      error: `Plan mismatch: expected ${expectedPlanId}, received ${payloadPlanId}`
    };
  }

  const customMetadata: Record<string, any> = {
    ...(payload.metadata || {}),
    ...(payload.custom_fields || {}),
    ...(payload.data?.custom_fields || {}),
    ...(payload.data?.checkout_configuration?.metadata || {}),
    ...(payload.data?.metadata || {}),
    ...(payload.data?.custom_metadata || {})
  };
  const explicitCommunityId: string | undefined =
    customMetadata.community_id ||
    customMetadata.communityId ||
    payload.data?.user?.custom_fields?.community_id ||
    payload.communityId ||
    undefined;
  const explicitScopeKey: string | undefined =
    customMetadata.scope_key ||
    customMetadata.scopeKey ||
    payload.data?.user?.custom_fields?.scope_key ||
    payload.scopeKey ||
    undefined;
  const explicitWorkspaceId: string | undefined =
    customMetadata.billing_workspace_id || customMetadata.billingWorkspaceId || undefined;
  const explicitOwnerId: string | undefined =
    customMetadata.owner_user_id || customMetadata.ownerUserId || undefined;
  const explicitCheckoutId: string | undefined =
    customMetadata.checkout_id || customMetadata.checkoutId || undefined;
  const whopCheckoutConfigId: string | undefined =
    payload.data?.checkout_configuration_id ||
    payload.data?.checkout_configuration?.id ||
    payload.data?.checkout_id ||
    undefined;

  const providerSubscriptionId = payload.data?.membership_id || payload.data?.id || payload.id;
  const providerCustomerId = payload.data?.user_id || payload.data?.user?.id || payload.user_id;
  const buyerEmail = payload.data?.user?.email || payload.data?.email || payload.email;

  const db = getDatabase();
  let resolvedCommunityId = explicitCommunityId;
  let resolvedScopeKey = explicitScopeKey;
  let resolvedWorkspaceId = explicitWorkspaceId;
  let resolvedOwnerId = explicitOwnerId;
  let resolvedCheckoutId = explicitCheckoutId;
  let matchedPendingCheckout: ReturnType<typeof dbOperations.findPendingCheckoutForWebhook> = null;

  if (!resolvedOwnerId && resolvedWorkspaceId) {
    const ws = (db.billingWorkspaces || []).find((w) => w.id === resolvedWorkspaceId);
    if (ws) resolvedOwnerId = ws.ownerUserId;
  }

  if (!resolvedCommunityId || !resolvedOwnerId || !resolvedScopeKey || !payloadPlanId) {
    let matchedUserId: string | undefined = resolvedOwnerId;
    if (!matchedUserId && buyerEmail) {
      const buyer = db.users.find((u) => u.email.toLowerCase() === String(buyerEmail).toLowerCase());
      matchedUserId = buyer?.id;
    }
    const pending = dbOperations.findPendingCheckoutForWebhook({
      checkoutId: explicitCheckoutId,
      whopCheckoutConfigId,
      billingWorkspaceId: resolvedWorkspaceId,
      communityId: resolvedCommunityId,
      scopeKey: resolvedScopeKey,
      userId: matchedUserId,
      planId: payloadPlanId || expectedPlanId
    });
    if (pending) {
      matchedPendingCheckout = pending;
      resolvedCommunityId = resolvedCommunityId || pending.communityId;
      resolvedScopeKey = resolvedScopeKey || pending.scopeKey;
      resolvedWorkspaceId = resolvedWorkspaceId || pending.billingWorkspaceId;
      resolvedOwnerId = resolvedOwnerId || pending.ownerUserId || pending.userId;
      resolvedCheckoutId = pending.id;
    }
  }

  // Correlate strictly by exact providerSubscriptionId on renewal/cancel webhooks when metadata is omitted
  if ((!resolvedCommunityId || !resolvedOwnerId || !resolvedScopeKey) && providerSubscriptionId) {
    const subRow = (db.subscriptions || []).find((s) => s.providerSubscriptionId === providerSubscriptionId);
    if (subRow) {
      resolvedCommunityId = resolvedCommunityId || subRow.communityId;
      resolvedScopeKey = resolvedScopeKey || subRow.scopeKey;
      const comm = (db.communities || []).find((c) => c.id === subRow.communityId);
      if (comm?.ownerId) resolvedOwnerId = resolvedOwnerId || comm.ownerId;
    }
  }

  // Strict per-workspace isolation: NEVER fall back to owner's first community!
  if (!resolvedCommunityId) {
    return {
      valid: false,
      provider: 'whop',
      statusCode: 400,
      error: 'Unable to uniquely resolve target workspace/community from Whop metadata, pending checkout, or subscription ID'
    };
  }

  // Strict Plan ID fail-closed guard on Pro activation events
  const effectivePlanId = payloadPlanId || matchedPendingCheckout?.planId;
  if (PRO_ACTIVE_ACTIONS.has(action) && expectedPlanId) {
    if (!effectivePlanId) {
      return {
        valid: false,
        provider: 'whop',
        statusCode: 422,
        error: `Missing Whop plan_id on activation event (expected ${expectedPlanId})`
      };
    }
    if (effectivePlanId !== expectedPlanId) {
      return {
        valid: false,
        provider: 'whop',
        statusCode: 422,
        error: `Plan mismatch: expected ${expectedPlanId}, received ${effectivePlanId}`
      };
    }
  }

  // Strict Owner verification: only the true community owner (or platform_admin) may activate/alter Pro billing
  const targetComm = resolvedCommunityId
    ? (db.communities || []).find((c) => c.id === resolvedCommunityId)
    : undefined;
  if (targetComm?.ownerId) {
    if (explicitOwnerId && explicitOwnerId !== targetComm.ownerId) {
      return {
        valid: false,
        provider: 'whop',
        statusCode: 403,
        error: 'Owner mismatch: only the community owner can activate Pro billing'
      };
    }
    if (
      matchedPendingCheckout?.ownerUserId &&
      matchedPendingCheckout.ownerUserId !== targetComm.ownerId
    ) {
      return {
        valid: false,
        provider: 'whop',
        statusCode: 403,
        error: 'Pending checkout owner mismatch with community owner'
      };
    }
    if (buyerEmail) {
      const buyerUser = db.users.find((u) => u.email.toLowerCase() === String(buyerEmail).toLowerCase());
      if (buyerUser && buyerUser.id !== targetComm.ownerId && buyerUser.platformRole !== 'platform_admin') {
        return {
          valid: false,
          provider: 'whop',
          statusCode: 403,
          error: 'Member account cannot activate Pro billing for another owner community'
        };
      }
      // On Pro activation with no explicit owner/pending checkout correlation, fail closed if email is unrecognized
      if (
        !buyerUser &&
        PRO_ACTIVE_ACTIONS.has(action) &&
        !explicitOwnerId &&
        !matchedPendingCheckout
      ) {
        return {
          valid: false,
          provider: 'whop',
          statusCode: 403,
          error: 'Unrecognized buyer email without verified checkout or owner correlation'
        };
      }
    }
    if (!resolvedOwnerId) {
      resolvedOwnerId = targetComm.ownerId;
    }
  }

  const deterministicFallbackId = `whop_body_${crypto
    .createHash('sha256')
    .update(rawBody)
    .digest('hex')
    .slice(0, 24)}`;

  const paymentAmountField =
    payload.data?.final_amount ??
    payload.data?.amount_paid ??
    payload.data?.subtotal ??
    payload.data?.amount;
  const planPriceField =
    payload.data?.plan?.renewal_price ?? payload.data?.plan?.initial_price;
  const rawAmount = paymentAmountField ?? planPriceField ?? undefined;
  const fromPlanPrice = paymentAmountField === undefined && planPriceField !== undefined;
  let parsedAmountUsd: number | undefined;
  if (typeof rawAmount === 'number' && Number.isFinite(rawAmount) && rawAmount >= 0) {
    const explicitCentsFlag = payload.data?.amount_in_cents;
    const isPaymentEvent = action.startsWith('payment.') || action.startsWith('invoice.');
    let isCents = false;
    if (explicitCentsFlag === true) {
      isCents = true;
    } else if (explicitCentsFlag === false || fromPlanPrice) {
      isCents = false;
    } else if (
      typeof planPriceField === 'number' &&
      Number.isFinite(planPriceField) &&
      planPriceField > 0 &&
      Number.isInteger(rawAmount)
    ) {
      // Disambiguate cents vs dollars accurately using the plan price when provided
      const diffDollars = Math.abs(rawAmount - planPriceField);
      const diffCents = Math.abs(rawAmount / 100 - planPriceField);
      isCents = diffCents < diffDollars;
    } else if (isPaymentEvent && Number.isInteger(rawAmount) && rawAmount >= 500) {
      isCents = true;
    }
    parsedAmountUsd = isCents ? Number((rawAmount / 100).toFixed(2)) : Number(rawAmount.toFixed(2));
  } else if (typeof rawAmount === 'string' && rawAmount.trim() !== '') {
    const n = Number(rawAmount);
    if (Number.isFinite(n) && n >= 0) parsedAmountUsd = Number(n.toFixed(2));
  }
  const parsedCurrencyRaw =
    payload.data?.currency || payload.data?.plan?.currency || payload.currency || undefined;
  const parsedCurrency =
    typeof parsedCurrencyRaw === 'string' && /^[A-Za-z]{3}$/.test(parsedCurrencyRaw.trim())
      ? parsedCurrencyRaw.trim().toUpperCase()
      : undefined;

  const eventTimestamp =
    toIsoIfValid(payload.created_at) ||
    toIsoIfValid(payload.timestamp) ||
    toIsoIfValid(payload.data?.updated_at) ||
    toIsoIfValid(payload.data?.created_at) ||
    toIsoIfValid(timestamp) ||
    new Date().toISOString();

  let paymentStatus: PaymentStatus | undefined;
  if (action === 'payment.refunded' || action === 'refund.created') {
    paymentStatus = 'refunded';
  } else if (action === 'charge.disputed' || action === 'dispute.created') {
    paymentStatus = 'disputed';
  } else if (PAST_DUE_ACTIONS.has(action)) {
    paymentStatus = 'failed';
  } else if (PRO_ACTIVE_ACTIONS.has(action)) {
    paymentStatus = 'paid';
  }

  return {
    valid: true,
    provider: 'whop',
    eventType: action,
    eventId: webhookId || payload.id || deterministicFallbackId,
    communityId: resolvedCommunityId,
    scopeKey: resolvedScopeKey,
    billingWorkspaceId: resolvedWorkspaceId,
    ownerUserId: resolvedOwnerId,
    checkoutId: resolvedCheckoutId,
    planId: effectivePlanId || expectedPlanId,
    tier,
    status,
    cancelAtPeriodEnd,
    providerSubscriptionId,
    providerCustomerId,
    periodStart,
    periodEnd,
    amountUsd: parsedAmountUsd,
    currency: parsedCurrency,
    eventTimestamp,
    paymentStatus,
    rawPayload: payload
  };
}

/**
 * Process a verified payment event with strict idempotency
 */
export function processVerifiedPaymentEvent(
  verification: WebhookVerificationResult
): { success: boolean; message: string; duplicate?: boolean; ignoredOutOfOrder?: boolean } {
  if (!verification.valid || (!verification.communityId && !verification.ownerUserId)) {
    return { success: false, message: verification.error || 'Invalid webhook event verification' };
  }

  const db = getDatabase();
  const targetCommId = verification.communityId;

  if (!targetCommId || !db.communities.some((c) => c.id === targetCommId)) {
    return { success: false, message: `Target community "${verification.communityId || 'missing'}" does not exist` };
  }
  const canonicalEventScopeKey = verification.scopeKey || `community:${targetCommId}`;

  if (!db.webhookEvents) db.webhookEvents = [];

  const existingEvent = db.webhookEvents.find(
    (e) => e.eventId === verification.eventId && e.provider === verification.provider
  );
  if (existingEvent && existingEvent.processed) {
    return {
      success: true,
      duplicate: true,
      message: `Event ${verification.eventId} already processed idempotently.`
    };
  }

  const now = new Date();
  const nextMonth = new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000);
  const incomingEventIso = verification.eventTimestamp || now.toISOString();
  const incomingEventMs = Date.parse(incomingEventIso) || 0;

  // Event-ordering guard: never let a delayed older event overwrite a newer subscription state
  const existingSub = getCommunitySubscription(targetCommId, verification.scopeKey);
  const storedEventMs = existingSub?.lastPaymentEventAt ? Date.parse(existingSub.lastPaymentEventAt) || 0 : 0;
  const isRefundOrDispute =
    verification.paymentStatus === 'refunded' || verification.paymentStatus === 'disputed';
  if (
    storedEventMs > 0 &&
    incomingEventMs > 0 &&
    incomingEventMs < storedEventMs &&
    !isRefundOrDispute
  ) {
    db.webhookEvents.push({
      id: `ev_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      provider: verification.provider,
      eventId: verification.eventId || `evt_${Date.now()}`,
      eventType: verification.eventType || 'unknown',
      communityId: targetCommId,
      scopeKey: canonicalEventScopeKey,
      amountUsd: verification.amountUsd,
      currency: verification.currency,
      paymentStatus: verification.paymentStatus,
      payload: { ...(verification.rawPayload || {}), scope_key: canonicalEventScopeKey },
      processed: true,
      processedAt: now.toISOString(),
      error: 'ignored_out_of_order',
      receivedAt: now.toISOString()
    });
    saveDatabase(db);
    return {
      success: true,
      ignoredOutOfOrder: true,
      message: `Ignored stale out-of-order event ${verification.eventType} (${incomingEventIso} < ${existingSub.lastPaymentEventAt}).`
    };
  }

  if (verification.status === 'past_due') {
    // On failed payment: keep existing Pro if already active (grace period), NEVER upgrade Free to Pro!
    const keptTier: PlanTier =
      existingSub.tier === 'pro' && existingSub.status !== 'pending_payment' && existingSub.status !== 'draft'
        ? 'pro'
        : 'free';
    applySubscriptionUpdate({
      communityId: targetCommId,
      scopeKey: verification.scopeKey,
      ownerUserId: verification.ownerUserId,
      provider: verification.provider,
      tier: keptTier,
      status: 'past_due',
      providerSubscriptionId: verification.providerSubscriptionId,
      providerCustomerId: verification.providerCustomerId,
      providerPlanId: verification.planId,
      eventId: verification.eventId,
      currentPeriodStart: verification.periodStart || existingSub.currentPeriodStart || now.toISOString(),
      currentPeriodEnd: verification.periodEnd || existingSub.currentPeriodEnd || nextMonth.toISOString(),
      cancelAtPeriodEnd: false,
      amountUsd: verification.amountUsd,
      currency: verification.currency,
      eventTimestamp: incomingEventIso,
      paymentStatus: 'failed'
    });
  } else if (verification.tier === 'free' || verification.status === 'canceled') {
    downgradeToFree(targetCommId, `Webhook event: ${verification.eventType}`, {
      cancelAtPeriodEnd: verification.cancelAtPeriodEnd,
      currentPeriodEnd: verification.periodEnd,
      ownerUserId: verification.ownerUserId,
      scopeKey: verification.scopeKey,
      eventId: verification.eventId,
      eventTimestamp: incomingEventIso,
      paymentStatus: verification.paymentStatus
    });
  } else {
    applySubscriptionUpdate({
      communityId: targetCommId,
      scopeKey: verification.scopeKey,
      ownerUserId: verification.ownerUserId,
      provider: verification.provider,
      tier: verification.tier || 'pro',
      status: verification.status || 'active',
      providerSubscriptionId: verification.providerSubscriptionId,
      providerCustomerId: verification.providerCustomerId,
      providerPlanId: verification.planId,
      eventId: verification.eventId,
      currentPeriodStart: verification.periodStart || now.toISOString(),
      currentPeriodEnd: verification.periodEnd || nextMonth.toISOString(),
      cancelAtPeriodEnd: verification.cancelAtPeriodEnd ?? false,
      amountUsd: verification.amountUsd,
      currency: verification.currency,
      eventTimestamp: incomingEventIso,
      paymentStatus: verification.paymentStatus
    });
    dbOperations.completePendingCheckout(
      targetCommId,
      verification.checkoutId,
      verification.billingWorkspaceId,
      verification.scopeKey
    );
  }

  db.webhookEvents.push({
    id: `ev_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    provider: verification.provider,
    eventId: verification.eventId || `evt_${Date.now()}`,
    eventType: verification.eventType || 'unknown',
    communityId: targetCommId,
    scopeKey: canonicalEventScopeKey,
    amountUsd: verification.amountUsd,
    currency: verification.currency,
    paymentStatus: verification.paymentStatus,
    payload: { ...(verification.rawPayload || {}), scope_key: canonicalEventScopeKey },
    processed: true,
    processedAt: now.toISOString(),
    receivedAt: now.toISOString()
  });

  saveDatabase(db);
  return { success: true, message: `Successfully processed ${verification.eventType} for ${targetCommId}` };
}
