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

const BOT_UA_PATTERN = /bot|crawl|spider|telegrambot|discordbot|facebookexternalhit|whatsapp|slackbot|preview|slurp|mediapartners/i;
const FALLBACK_GUEST_COOKIE_SECRET = crypto.randomBytes(32).toString('hex');

function getGuestCookieSecret(env: any): string {
  const configured = String(env?.SESSION_SECRET || env?.CRON_SECRET || env?.SUPABASE_SECRET_KEY || '').trim();
  return configured || FALLBACK_GUEST_COOKIE_SECRET;
}

function createSignedGuestToken(secret: string): string {
  const nonce = crypto.randomBytes(18).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(nonce).digest('base64url').slice(0, 22);
  return `${nonce}.${sig}`;
}

function verifySignedGuestToken(raw: string | undefined, secret: string): string | null {
  if (!raw || !raw.includes('.')) return null;
  const parts = raw.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = crypto.createHmac('sha256', secret).update(parts[0]).digest('base64url').slice(0, 22);
  try {
    const a = Buffer.from(parts[1]);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  } catch {
    return null;
  }
  return parts[0];
}

function isBotOrPrefetchRequest(req: NextRequest): boolean {
  const ua = req.headers.get('user-agent') || '';
  if (BOT_UA_PATTERN.test(ua)) return true;
  const purpose = (req.headers.get('purpose') || req.headers.get('sec-purpose') || req.headers.get('x-moz') || '').toLowerCase();
  return purpose.includes('prefetch') || purpose.includes('preview');
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ type: string; id: string }>; env?: any }
) {
  const env = await resolveRuntimeEnvAsync(context?.env);
  await ensureDatabaseHydrated(env);
  const { type, id } = await context.params;
  const trackView = !isBotOrPrefetchRequest(req);

  let data: any = null;
  switch (type) {
    case 'room': data = getPublicRoomView(id, { trackView, userAgent: req.headers.get('user-agent') }); break;
    case 'project': data = getPublicProjectView(id, { trackView }); break;
    case 'relay': data = getPublicRelayView(id, { trackView }); break;
    case 'exchange': data = getPublicExchangeView(id, { trackView }); break;
    case 'feedback': data = getPublicFeedbackView(id, { trackView }); break;
    case 'idea': data = getPublicIdeaView(id, { trackView }); break;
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
    const shareActorKey = authUser?.id ? `u:${authUser.id}` : `ip:${clientIp}`;
    const shareRl = await checkRateLimitAsync(
      { key: `public_room_share:${id}:${shareActorKey}`, limit: 1, windowMs: 10 * 60_000 },
      env
    );
    if (!shareRl.allowed) {
      const existing = getPublicRoomView(id, { trackView: false });
      if (!existing) {
        return NextResponse.json({ success: false, error: 'Open Room not found or private' }, { status: 404 });
      }
      return NextResponse.json({ success: true, deduplicated: true });
    }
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
  const networkFingerprint = crypto
    .createHash('sha256')
    .update(`room:${id}|ip:${clientIp}|ua:${ua}|lang:${acceptLang}`)
    .digest('hex')
    .slice(0, 32);
  const cookieSecret = getGuestCookieSecret(env);
  const rawCookieToken = req.cookies.get('cos_guest_voter')?.value;
  const verifiedNonce = verifySignedGuestToken(rawCookieToken, cookieSecret);
  const issuedCookieToken = verifiedNonce ? null : createSignedGuestToken(cookieSecret);
  const guestIdentityId = verifiedNonce || (issuedCookieToken ? issuedCookieToken.split('.')[0] : networkFingerprint);
  const effectiveGuestToken = crypto
    .createHash('sha256')
    .update(`guest_vote:${id}:${guestIdentityId}`)
    .digest('hex')
    .slice(0, 32);

  let res: any;
  if (parsed.data.action === 'vote') {
    if (!authUser) {
      // Short burst limit blocks rapid cookie-clear spam while keeping NAT tolerance for shared networks.
      const burstRl = await checkRateLimitAsync(
        { key: `guest_vote_fp_burst:${id}:${networkFingerprint}`, limit: 2, windowMs: 60_000 },
        env
      );
      if (!burstRl.allowed) {
        return NextResponse.json(
          { success: false, error: 'Too many rapid guest votes from this network. Please wait a moment or sign in.', code: 'vote_burst_limited' },
          { status: 429 }
        );
      }
      // Allow up to 5 guest votes per shared network fingerprint (NAT tolerance),
      // while strictly limiting each verified opaque guest cookie to 1 vote.
      const voteRl = await checkRateLimitAsync(
        { key: `guest_vote_fp:${id}:${networkFingerprint}`, limit: 5, windowMs: 30 * 24 * 60 * 60_000 },
        env
      );
      if (!voteRl.allowed) {
        return NextResponse.json(
          { success: false, error: 'Vote limit reached from this network. Sign in for verified participation.' },
          { status: 429 }
        );
      }
      if (verifiedNonce) {
        const cookieRl = await checkRateLimitAsync(
          { key: `guest_vote_ck:${id}:${verifiedNonce}`, limit: 1, windowMs: 30 * 24 * 60 * 60_000 },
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
      if (verifiedNonce) {
        const guestRespCookieRl = await checkRateLimitAsync(
          { key: `guest_resp_ck:${id}:${verifiedNonce}`, limit: 2, windowMs: 24 * 60 * 60_000 },
          env
        );
        if (!guestRespCookieRl.allowed) {
          return NextResponse.json(
            { success: false, error: 'Please sign in to post repeated responses in this Open Room.', code: 'auth_required_for_repeat_response' },
            { status: 401 }
          );
        }
      }
      const guestRespRl = await checkRateLimitAsync(
        { key: `guest_resp_fp:${id}:${networkFingerprint}`, limit: 3, windowMs: 24 * 60 * 60_000 },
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
    return NextResponse.json(
      { success: false, error: res.error, ...(res.code ? { code: res.code } : {}) },
      { status: res.status }
    );
  }
  const persistRes = await persistDatabaseNow(env);
  if (!persistRes.ok) {
    return NextResponse.json(
      { success: false, error: persistRes.error || 'Failed to persist room interaction.' },
      { status: 503 }
    );
  }
  const publicView = getPublicRoomView(id, {
    trackView: false,
    hasVoted: parsed.data.action === 'vote'
  });
  const response = NextResponse.json({ success: true, data: publicView });
  if (!authUser && issuedCookieToken) {
    const isHttps = req.nextUrl.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
    response.cookies.set('cos_guest_voter', issuedCookieToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isHttps,
      maxAge: 60 * 60 * 24 * 30,
      path: '/'
    });
  }
  return response;
}
