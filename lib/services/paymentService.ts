// Community OS — Whop Billing Verification & Idempotent Webhook Processor
// Strict Standard Webhooks v1,<b64> Signature Checks, Owner/Plan Correlation & Paid-Through Lifecycle
import crypto from 'crypto';
import { PaymentProvider, PaymentStatus, PlanTier, SubscriptionStatus } from '@/lib/types';
import {
  applySubscriptionUpdate,
  downgradeToFree,
  getCommunitySubscription,
  isSubscriptionProEffective
} from './subscriptionService';
import { dbOperations, getDatabase, saveDatabase } from '@/lib/db/store';
import { getCurrencyDecimals, getWhopProPlanId, PAST_DUE_GRACE_PERIOD_DAYS } from '@/lib/plans';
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
  providerPaymentId?: string;
  providerInvoiceId?: string;
  providerRefundId?: string;
  providerDisputeId?: string;
  providerCheckoutConfigId?: string;
  periodStart?: string;
  periodEnd?: string;
  amountUsd?: number;
  amountMinorUnits?: number;
  currency?: string;
  currencyDecimals?: number;
  billingType?: 'renewal' | 'one_time' | 'unknown';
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

  // Fail closed whenever WHOP_WEBHOOK_SECRET is not configured (except explicit automated test runs)
  if (!secret && env.NODE_ENV !== 'test') {
    return {
      valid: false,
      provider: 'whop',
      statusCode: 503,
      error: 'WHOP_WEBHOOK_SECRET is not configured'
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
    // Standard Webhooks strictly binds signature to `${webhookId}.${timestamp}.${rawBody}` whenever webhookId is present.
    // Never fall back to dropping webhookId, and only allow legacy sha256= hex when no webhook-id header was supplied.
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
        }
        if (verified) break;
      }
    }

    const allowLegacySignature =
      String(env.WHOP_ALLOW_LEGACY_WEBHOOK_SIGNATURE || '').toLowerCase() === 'true';
    if (!verified && !webhookId && allowLegacySignature) {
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

  const isMembershipOrSubAction = action.startsWith('membership.') || action.startsWith('subscription.');
  const isPaymentAction = action.startsWith('payment.');
  const isInvoiceAction = action.startsWith('invoice.');
  const isRefundAction = action.startsWith('refund.') || action === 'payment.refunded';
  const isDisputeAction = action.startsWith('dispute.') || action === 'charge.disputed';

  const providerSubscriptionId: string | undefined =
    payload.data?.membership_id ||
    payload.data?.subscription_id ||
    (isMembershipOrSubAction ? payload.data?.id : undefined);
  const providerPaymentId: string | undefined =
    payload.data?.payment_id || (isPaymentAction ? payload.data?.id : undefined);
  const providerInvoiceId: string | undefined =
    payload.data?.invoice_id || (isInvoiceAction ? payload.data?.id : undefined);
  const providerRefundId: string | undefined =
    payload.data?.refund_id || (isRefundAction && action.startsWith('refund.') ? payload.data?.id : undefined);
  const providerDisputeId: string | undefined =
    payload.data?.dispute_id || (isDisputeAction ? payload.data?.id : undefined);
  const providerCustomerId = payload.data?.user_id || payload.data?.user?.id || payload.user_id;
  const buyerEmail = payload.data?.user?.email || payload.data?.email || payload.email;

  const rawBillingType = String(payload.data?.plan?.billing_type || payload.data?.billing_type || '').trim().toLowerCase();
  const billingType: 'renewal' | 'one_time' | 'unknown' =
    rawBillingType === 'renewal' ? 'renewal' : rawBillingType === 'one_time' ? 'one_time' : 'unknown';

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
    const pendingRes = dbOperations.findPendingCheckoutForWebhookDetailed({
      checkoutId: explicitCheckoutId,
      whopCheckoutConfigId,
      billingWorkspaceId: resolvedWorkspaceId,
      communityId: resolvedCommunityId,
      scopeKey: resolvedScopeKey,
      userId: matchedUserId,
      planId: payloadPlanId || expectedPlanId
    });
    if (pendingRes.ambiguous) {
      return {
        valid: false,
        provider: 'whop',
        statusCode: 409,
        error: pendingRes.conflict || 'Ambiguous pending checkout match for webhook payload'
      };
    }
    if (pendingRes.conflict && !resolvedCommunityId) {
      return {
        valid: false,
        provider: 'whop',
        statusCode: 409,
        error: pendingRes.conflict
      };
    }
    const pending = pendingRes.checkout;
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

  const parsedCurrencyRaw =
    payload.data?.amount_due?.currency ||
    payload.data?.money?.currency ||
    payload.data?.currency ||
    payload.data?.plan?.currency ||
    payload.currency ||
    undefined;
  const parsedCurrency =
    typeof parsedCurrencyRaw === 'string' && /^[A-Za-z]{3}$/.test(parsedCurrencyRaw.trim())
      ? parsedCurrencyRaw.trim().toUpperCase()
      : undefined;
  const currencyDecimals = parsedCurrency ? getCurrencyDecimals(parsedCurrency) : 2;
  const scale = Math.pow(10, currencyDecimals);

  // Explicit minor-unit / major-unit amount parsing — no >= 500 guessing!
  // Precedence:
  // 1) Explicit cents fields (*_cents)
  // 2) Structured Money objects ({ amount, currency, decimals })
  // 3) Explicit amount_in_cents flag (true => minor units, false => major units)
  // 4) Plan prices (initial_price / renewal_price) => major units per verified Whop Plan schema
  // 5) Payment/invoice numeric amounts: minor units ONLY when matching plan price confirms scale; otherwise major units
  const explicitCentsField =
    payload.data?.final_amount_cents ??
    payload.data?.amount_paid_cents ??
    payload.data?.amount_cents ??
    payload.data?.total_cents;
  const moneyObj = payload.data?.amount_due ?? payload.data?.money;
  const paymentAmountField =
    payload.data?.final_amount ??
    payload.data?.amount_paid ??
    payload.data?.subtotal ??
    payload.data?.amount;
  const planPriceField =
    payload.data?.plan?.renewal_price ?? payload.data?.plan?.initial_price;

  let amountMinorUnits: number | undefined;
  if (explicitCentsField !== undefined && explicitCentsField !== null) {
    const n = Number(explicitCentsField);
    if (Number.isFinite(n) && n >= 0 && Number.isInteger(n)) {
      amountMinorUnits = n;
    }
  } else if (moneyObj && typeof moneyObj === 'object' && moneyObj.amount !== undefined) {
    const n = Number(moneyObj.amount);
    if (Number.isFinite(n) && n >= 0) {
      amountMinorUnits = Math.round(n * scale);
    }
  } else {
    const rawAmount = paymentAmountField ?? planPriceField ?? undefined;
    const fromPlanPrice = paymentAmountField === undefined && planPriceField !== undefined;
    const explicitCentsFlag = payload.data?.amount_in_cents;
    if (typeof rawAmount === 'number' && Number.isFinite(rawAmount) && rawAmount >= 0) {
      let isMinorUnits = false;
      if (explicitCentsFlag === true) {
        isMinorUnits = true;
      } else if (explicitCentsFlag === false || fromPlanPrice) {
        isMinorUnits = false;
      } else if (
        typeof planPriceField === 'number' &&
        Number.isFinite(planPriceField) &&
        planPriceField > 0 &&
        Number.isInteger(rawAmount) &&
        currencyDecimals > 0
      ) {
        const diffMajor = Math.abs(rawAmount - planPriceField);
        const diffMinor = Math.abs(rawAmount / scale - planPriceField);
        if (diffMinor < 0.01 && diffMajor >= 0.01) {
          isMinorUnits = true;
        }
      }
      amountMinorUnits = isMinorUnits ? Math.round(rawAmount) : Math.round(rawAmount * scale);
    } else if (typeof rawAmount === 'string' && rawAmount.trim() !== '') {
      const cleaned = rawAmount.trim();
      const n = Number(cleaned);
      if (Number.isFinite(n) && n >= 0) {
        if (explicitCentsFlag === true && /^\d+$/.test(cleaned)) {
          amountMinorUnits = Math.round(n);
        } else {
          amountMinorUnits = Math.round(n * scale);
        }
      }
    }
  }

  const parsedAmountUsd =
    amountMinorUnits !== undefined && parsedCurrency === 'USD'
      ? Number((amountMinorUnits / scale).toFixed(currencyDecimals))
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
    providerPaymentId,
    providerInvoiceId,
    providerRefundId,
    providerDisputeId,
    providerCheckoutConfigId: whopCheckoutConfigId,
    periodStart,
    periodEnd,
    amountUsd: parsedAmountUsd,
    amountMinorUnits,
    currency: parsedCurrency,
    currencyDecimals,
    billingType,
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
  const incomingEventIso = verification.eventTimestamp || now.toISOString();
  const incomingEventMs = Date.parse(incomingEventIso) || 0;

  // Event-ordering guard: never let a delayed older event overwrite a newer subscription state
  const existingSub = getCommunitySubscription(targetCommId, verification.scopeKey);
  const storedEventMs = existingSub?.lastPaymentEventAt ? Date.parse(existingSub.lastPaymentEventAt) || 0 : 0;
  const isRefundOrDispute =
    verification.paymentStatus === 'refunded' || verification.paymentStatus === 'disputed';

  const recordEvent = (extra?: { error?: string }) => {
    db.webhookEvents!.push({
      id: `ev_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      provider: verification.provider,
      eventId: verification.eventId || `evt_${Date.now()}`,
      eventType: verification.eventType || 'unknown',
      communityId: targetCommId,
      scopeKey: canonicalEventScopeKey,
      amountUsd: verification.amountUsd,
      amountMinorUnits: verification.amountMinorUnits,
      currency: verification.currency,
      currencyDecimals: verification.currencyDecimals,
      paymentStatus: verification.paymentStatus,
      providerSubscriptionId: verification.providerSubscriptionId,
      providerPaymentId: verification.providerPaymentId,
      providerInvoiceId: verification.providerInvoiceId,
      providerRefundId: verification.providerRefundId,
      providerDisputeId: verification.providerDisputeId,
      providerCheckoutConfigId: verification.providerCheckoutConfigId,
      payload: { ...(verification.rawPayload || {}), scope_key: canonicalEventScopeKey },
      processed: true,
      processedAt: now.toISOString(),
      error: extra?.error,
      receivedAt: now.toISOString()
    });
  };

  if (
    storedEventMs > 0 &&
    incomingEventMs > 0 &&
    incomingEventMs < storedEventMs &&
    !isRefundOrDispute
  ) {
    recordEvent({ error: 'ignored_out_of_order' });
    saveDatabase(db);
    return {
      success: true,
      ignoredOutOfOrder: true,
      message: `Ignored stale out-of-order event ${verification.eventType} (${incomingEventIso} < ${existingSub.lastPaymentEventAt}).`
    };
  }

  // Guard refunds/disputes on older payments so they never revoke a newer renewal period
  if (
    isRefundOrDispute &&
    existingSub.providerPaymentId &&
    verification.providerPaymentId &&
    existingSub.providerPaymentId !== verification.providerPaymentId &&
    storedEventMs > 0 &&
    incomingEventMs > 0 &&
    incomingEventMs < storedEventMs
  ) {
    recordEvent({ error: 'ignored_stale_payment_refund' });
    saveDatabase(db);
    return {
      success: true,
      ignoredOutOfOrder: true,
      message: `Recorded historical ${verification.eventType} for prior payment ${verification.providerPaymentId} without revoking current renewal ${existingSub.providerPaymentId}.`
    };
  }

  if (verification.status === 'past_due') {
    // On failed payment: keep existing Pro ONLY if already active/grace-eligible, with explicit bounded grace period.
    // NEVER upgrade Free/draft/pending workspaces to Pro!
    const wasEffectivePro =
      existingSub.tier === 'pro' &&
      existingSub.status !== 'pending_payment' &&
      existingSub.status !== 'draft' &&
      isSubscriptionProEffective(existingSub, now);
    const keptTier: PlanTier = wasEffectivePro ? 'pro' : 'free';
    const gracePeriodStart = wasEffectivePro
      ? existingSub.gracePeriodStart || now.toISOString()
      : undefined;
    const gracePeriodEnd = wasEffectivePro
      ? existingSub.gracePeriodEnd ||
        new Date(now.getTime() + PAST_DUE_GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000).toISOString()
      : undefined;

    applySubscriptionUpdate({
      communityId: targetCommId,
      scopeKey: verification.scopeKey,
      ownerUserId: verification.ownerUserId,
      provider: verification.provider,
      tier: keptTier,
      status: 'past_due',
      providerSubscriptionId: verification.providerSubscriptionId,
      providerCustomerId: verification.providerCustomerId,
      providerPaymentId: verification.providerPaymentId,
      providerInvoiceId: verification.providerInvoiceId,
      providerCheckoutConfigId: verification.providerCheckoutConfigId,
      providerPlanId: verification.planId,
      eventId: verification.eventId,
      lastVerifiedProviderState: verification.eventType,
      currentPeriodStart: verification.periodStart || existingSub.currentPeriodStart,
      currentPeriodEnd: verification.periodEnd || existingSub.currentPeriodEnd,
      gracePeriodStart,
      gracePeriodEnd,
      cancelAtPeriodEnd: false,
      amountUsd: verification.amountUsd,
      paidAmountMinorUnits: verification.amountMinorUnits,
      paidCurrency: verification.currency,
      currency: verification.currency,
      billingType: verification.billingType,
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
      paymentStatus: verification.paymentStatus,
      providerCanceledAt:
        verification.status === 'canceled' && !verification.cancelAtPeriodEnd ? incomingEventIso : undefined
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
      providerPaymentId: verification.providerPaymentId,
      providerInvoiceId: verification.providerInvoiceId,
      providerCheckoutConfigId: verification.providerCheckoutConfigId,
      providerPlanId: verification.planId,
      eventId: verification.eventId,
      lastVerifiedProviderState: verification.eventType,
      currentPeriodStart: verification.periodStart || now.toISOString(),
      // Never invent a 31-day period end when omitted by the provider (especially for one_time plans)
      currentPeriodEnd: verification.periodEnd,
      gracePeriodStart: undefined,
      gracePeriodEnd: undefined,
      cancelAtPeriodEnd: verification.cancelAtPeriodEnd ?? false,
      amountUsd: verification.amountUsd,
      paidAmountMinorUnits: verification.amountMinorUnits,
      paidCurrency: verification.currency,
      currency: verification.currency,
      billingType: verification.billingType,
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

  recordEvent();
  saveDatabase(db);
  return { success: true, message: `Successfully processed ${verification.eventType} for ${targetCommId}` };
}
