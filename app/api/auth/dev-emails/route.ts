import { NextRequest, NextResponse } from 'next/server';
import { getDatabase } from '@/lib/db/store';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  if (env.NODE_ENV === 'production') {
    return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
  }
  const authUser = await getAuthenticatedUserFromRequest(req, env);
  if (!authUser || authUser.platformRole !== 'platform_admin') {
    return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
  }
  try {
    const db = getDatabase();
    const emails = (db.devEmails || []).slice(0, 10).map((e) => ({
      id: e.id,
      to: e.to,
      subject: e.subject,
      deliveryProvider: e.deliveryProvider,
      deliveryStatus: e.deliveryStatus,
      deliveryError: e.deliveryError,
      sentAt: e.sentAt
    }));
    return NextResponse.json({
      success: true,
      hasExternalSmtp: Boolean(env.RESEND_API_KEY),
      emails
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
