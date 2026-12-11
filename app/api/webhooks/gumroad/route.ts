import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { verifyGumroadWebhook, processVerifiedPaymentEvent } from '@/lib/services/paymentService';
import { resolveRuntimeEnvAsync } from '@/lib/env';

/**
 * POST /api/webhooks/gumroad
 * Handles verified webhook events from Gumroad as modular backup
 */
export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const formData = await req.formData();
    const data: Record<string, any> = {};
    formData.forEach((value, key) => {
      data[key] = value.toString();
    });

    const verification = verifyGumroadWebhook(data, env);
    if (!verification.valid) {
      return NextResponse.json(
        { success: false, error: verification.error || 'Invalid Gumroad webhook verification' },
        { status: 401 }
      );
    }

    await ensureDatabaseHydrated(env);
    const processResult = processVerifiedPaymentEvent(verification);
    if (!processResult.success) {
      return NextResponse.json({ success: false, error: processResult.message }, { status: 400 });
    }
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json({ success: false, error: 'Database persistence failed' }, { status: 503 });
    }

    return NextResponse.json({ success: true, message: processResult.message });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
