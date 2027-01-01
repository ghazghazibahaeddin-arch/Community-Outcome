// Community Outcome — Public Signed Deep Link Verification & Safe Redirect API
import { NextRequest, NextResponse } from 'next/server';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { verifySignedDeepLink } from '@/lib/services/deepLinkService';

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const url = new URL(req.url);
  const token = url.searchParams.get('token') || '';
  const mode = url.searchParams.get('mode') || 'verify';

  const res = verifySignedDeepLink(token, env);
  if (!res.ok) {
    const status = res.code === 'expired' ? 410 : 400;
    return NextResponse.json({ success: false, code: res.code, error: res.error }, { status });
  }

  if (mode === 'redirect') {
    const dest = new URL(res.payload.t, url.origin);
    if (res.payload.r && !dest.searchParams.has('ref')) {
      dest.searchParams.set('ref', res.payload.r);
    }
    return NextResponse.redirect(dest, { status: 302 });
  }

  return NextResponse.json({
    success: true,
    purpose: res.payload.p,
    targetPath: res.payload.t,
    entityId: res.payload.id || null,
    referrerUserId: res.payload.r || null,
    expiresAt: new Date(res.payload.exp * 1000).toISOString()
  });
}
