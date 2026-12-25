// Community OS — Public Read-Only Growth View & Safe Guest Open Room Interaction Route
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody } from '@/lib/services/validation';
import {
  getPublicExchangeView,
  getPublicFeedbackView,
  getPublicIdeaView,
  getPublicProjectView,
  getPublicProofView,
  getPublicRelayView,
  getPublicRoomView,
  respondInOpenRoom,
  trackRoomShareClick,
  voteInOpenRoom
} from '@/lib/services/growthEngineService';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ type: string; id: string }>; env?: any }
) {
  const env = await resolveRuntimeEnvAsync(context?.env);
  await ensureDatabaseHydrated(env);
  const { type, id } = await context.params;

  let data: any = null;
  switch (type) {
    case 'room': data = getPublicRoomView(id); break;
    case 'project': data = getPublicProjectView(id); break;
    case 'relay': data = getPublicRelayView(id); break;
    case 'exchange': data = getPublicExchangeView(id); break;
    case 'feedback': data = getPublicFeedbackView(id); break;
    case 'idea': data = getPublicIdeaView(id); break;
    case 'proof': data = getPublicProofView(id); break;
    default:
      return NextResponse.json({ success: false, error: 'Invalid public resource type' }, { status: 400 });
  }
  if (!data) {
    return NextResponse.json({ success: false, error: 'Public item not found or private' }, { status: 404 });
  }
  return NextResponse.json({ success: true, type, data });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ type: string; id: string }>; env?: any }
) {
  const env = await resolveRuntimeEnvAsync(context?.env);
  const { type, id } = await context.params;
  if (type !== 'room') {
    return NextResponse.json(
      { success: false, error: 'Sign in to interact with this resource.' },
      { status: 401 }
    );
  }
  const clientIp = getClientIp(req);
  const rl = await checkRateLimitAsync(
    { key: `public_room_interact:${clientIp}:${id}`, limit: 20, windowMs: 10 * 60_000 },
    env
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { success: false, error: 'Too many requests. Please wait a moment.' },
      { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
    );
  }

  await ensureDatabaseHydrated(env);
  const authUser = await getAuthenticatedUserFromRequest(req);
  const parsed = await safeParseJsonBody<{
    action?: 'vote' | 'respond' | 'share';
    optionId?: string;
    reason?: string;
    body?: string;
    kind?: any;
    authorName?: string;
    resourceUrl?: string;
    guestToken?: string;
  }>(req);
  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }

  if (parsed.data.action === 'share') {
    const shareRes = trackRoomShareClick(id);
    if (!shareRes.ok) {
      return NextResponse.json({ success: false, error: 'Open Room not found or private' }, { status: 404 });
    }
    const persistShare = await persistDatabaseNow(env);
    if (!persistShare.ok) {
      return NextResponse.json({ success: false, error: persistShare.error || 'Failed to persist share click.' }, { status: 503 });
    }
    return NextResponse.json({ success: true, shareClicks: shareRes.shareClicks });
  }

  const ua = (req.headers.get('user-agent') || '').slice(0, 240);
  const acceptLang = (req.headers.get('accept-language') || '').slice(0, 120);
  // Server-derived guest fingerprint (never trust client-supplied guestToken, and do NOT let deleting cookies or opening incognito reset limits)
  const networkFingerprint = crypto
    .createHash('sha256')
    .update(`room:${id}|ip:${clientIp}|ua:${ua}|lang:${acceptLang}`)
    .digest('hex')
    .slice(0, 32);
  const cookieToken = req.cookies.get('cos_guest_voter')?.value;
  // Combine cookie signal with server fingerprint so neither clearing cookies nor forging headers alone bypasses limits
  const effectiveGuestToken = networkFingerprint;

  let res: any;
  if (parsed.data.action === 'vote') {
    if (!authUser) {
      const voteRl = await checkRateLimitAsync(
        { key: `guest_vote_fp:${id}:${networkFingerprint}`, limit: 1, windowMs: 30 * 24 * 60 * 60_000 },
        env
      );
      if (!voteRl.allowed) {
        return NextResponse.json(
          { success: false, error: 'You have already voted in this Open Room from this browser/network. Sign in for verified participation.' },
          { status: 409 }
        );
      }
      if (cookieToken) {
        const cookieRl = await checkRateLimitAsync(
          { key: `guest_vote_ck:${id}:${cookieToken.slice(0, 48)}`, limit: 1, windowMs: 30 * 24 * 60 * 60_000 },
          env
        );
        if (!cookieRl.allowed) {
          return NextResponse.json(
            { success: false, error: 'You have already voted in this Open Room. Sign in for verified participation.' },
            { status: 409 }
          );
        }
      }
    }
    res = voteInOpenRoom(id, {
      optionId: String(parsed.data.optionId || ''),
      userId: authUser?.id,
      guestToken: effectiveGuestToken,
      reason: parsed.data.reason,
      authorName: parsed.data.authorName
    });
  } else if (parsed.data.action === 'respond') {
    if (!authUser) {
      const guestRespRl = await checkRateLimitAsync(
        { key: `guest_resp_fp:${id}:${networkFingerprint}`, limit: 1, windowMs: 24 * 60 * 60_000 },
        env
      );
      if (!guestRespRl.allowed) {
        return NextResponse.json(
          { success: false, error: 'Please sign in to post repeated responses in this Open Room.', code: 'auth_required_for_repeat_response' },
          { status: 401 }
        );
      }
    }
    res = respondInOpenRoom(id, {
      userId: authUser?.id,
      authorName: parsed.data.authorName,
      body: String(parsed.data.body || ''),
      kind: parsed.data.kind,
      resourceUrl: parsed.data.resourceUrl
    });
  } else {
    return NextResponse.json({ success: false, error: 'Invalid room action.' }, { status: 400 });
  }

  if (!res.ok) {
    return NextResponse.json({ success: false, error: res.error }, { status: res.status });
  }
  const persistRes = await persistDatabaseNow(env);
  if (!persistRes.ok) {
    return NextResponse.json(
      { success: false, error: persistRes.error || 'Failed to persist room interaction.' },
      { status: 503 }
    );
  }
  const publicView = getPublicRoomView(id, { trackView: false });
  const response = NextResponse.json({ success: true, data: publicView });
  if (!authUser && !cookieToken) {
    const isHttps = req.nextUrl.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
    response.cookies.set('cos_guest_voter', effectiveGuestToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      maxAge: 60 * 60 * 24 * 30,
      path: '/'
    });
  }
  return response;
}
