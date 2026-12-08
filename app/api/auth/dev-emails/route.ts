import { NextRequest, NextResponse } from 'next/server';
import { getDatabase } from '@/lib/db/store';
import { resolveRuntimeEnvAsync } from '@/lib/env';

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  if (env.NODE_ENV === 'production') {
    return NextResponse.json({ success: false, error: 'Not found' }, { status: 404 });
  }
  try {
    const db = getDatabase();
    const emails = db.devEmails || [];
    return NextResponse.json({
      success: true,
      hasExternalSmtp: Boolean(env.RESEND_API_KEY),
      emails: emails.slice(0, 10)
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
