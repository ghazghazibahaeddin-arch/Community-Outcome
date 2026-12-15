import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { verifyWhopWebhook, processVerifiedPaymentEvent } from '@/lib/services/paymentService';
import { resolveRuntimeEnvAsync } from '@/lib/env';

/**
 * POST /api/webhooks/whop
 * Handles verified webhook events from Whop (Standard Webhooks HMAC-SHA256):
 * - Hydrates DB before verifyWhopWebhook so pendingCheckout tenant correlation works reliably.
 * - Claims atomic Supabase dedupe lock before processing, enforces owner & plan allowlist, never falls back to arbitrary tenants.
 */
export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const rawBody = await req.text();
    await ensureDatabaseHydrated(env);

    const verification = verifyWhopWebhook(rawBody, req.headers, env);
    if (!verification.valid) {
      console.warn('[Whop Webhook] Verification failed:', verification.error);
      return NextResponse.json(
        { success: false, error: verification.error || 'Invalid Whop webhook signature' },
        { status: verification.statusCode || 401 }
      );
    }

    const dedupeKey = verification.eventId ? `whop_${verification.eventId}` : '';
    if (dedupeKey) {
      const claimed = await dbOperations.recordWebhookInteractionIdAsync(dedupeKey, 'whop', env);
      if (!claimed) {
        return NextResponse.json({
          success: true,
          message: `Event ${verification.eventId} already processed idempotently.`,
          communityId: verification.communityId,
          billingWorkspaceId: verification.billingWorkspaceId,
          tier: verification.tier,
          status: verification.status,
          duplicate: true
        });
      }
    }

    const processResult = processVerifiedPaymentEvent(verification);
    if (!processResult.success) {
      if (dedupeKey) await dbOperations.releaseWebhookInteractionIdAsync(dedupeKey, env);
      return NextResponse.json({ success: false, error: processResult.message }, { status: 422 });
    }
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      if (dedupeKey) await dbOperations.releaseWebhookInteractionIdAsync(dedupeKey, env);
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Persistent database sync failed' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      message: processResult.message,
      communityId: verification.communityId,
      billingWorkspaceId: verification.billingWorkspaceId,
      tier: verification.tier,
      status: verification.status,
      duplicate: processResult.duplicate ?? false
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[Whop Webhook] Fatal error processing webhook:', message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function GET() {
  return NextResponse.json({
    status: 'online',
    provider: 'whop',
    endpoint: '/api/webhooks/whop',
    instructions: 'Configure this endpoint in your Whop Developer Dashboard under Webhooks.'
  });
}
