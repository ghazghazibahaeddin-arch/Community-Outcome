// Community Outcome — Signed Short Deep Link Token Service (HMAC-SHA256)
// Prevents parameter tampering, enforces expiry, restricts target paths to safe internal routes,
// and supports member invites, challenges, collaborations, achievements, communities, rooms, and growth campaigns.

import crypto from 'crypto';
import type { CloudflareEnv } from '@/lib/env';

export type DeepLinkPurpose =
  | 'member_invite'
  | 'challenge'
  | 'collaboration'
  | 'achievement'
  | 'community'
  | 'growth_campaign'
  | 'room';

export interface SignedDeepLinkPayload {
  /** Purpose of the deep link */
  p: DeepLinkPurpose;
  /** Safe relative internal path (always starts with '/', never '//' or protocol URL) */
  t: string;
  /** Optional target entity id */
  id?: string;
  /** Optional referrer user id */
  r?: string;
  /** Issued-at epoch seconds */
  iat: number;
  /** Expiration epoch seconds */
  exp: number;
}

const VALID_PURPOSES = new Set<DeepLinkPurpose>([
  'member_invite',
  'challenge',
  'collaboration',
  'achievement',
  'community',
  'growth_campaign',
  'room'
]);

const DEFAULT_TTL_SECONDS: Record<DeepLinkPurpose, number> = {
  member_invite: 7 * 86_400,
  challenge: 30 * 86_400,
  collaboration: 14 * 86_400,
  achievement: 90 * 86_400,
  community: 90 * 86_400,
  growth_campaign: 30 * 86_400,
  room: 14 * 86_400
};

function getSigningSecret(explicitEnv?: CloudflareEnv): Buffer {
  const envAny = (explicitEnv || {}) as Record<string, string | undefined>;
  const raw = String(
    envAny.DEEP_LINK_SIGNING_SECRET ||
      envAny.SESSION_SECRET ||
      envAny.AUTH_SECRET ||
      (typeof process !== 'undefined'
        ? process.env?.DEEP_LINK_SIGNING_SECRET || process.env?.SESSION_SECRET || process.env?.AUTH_SECRET
        : '') ||
      'community-os-local-deeplink-key'
  ).trim();
  return crypto.createHash('sha256').update(`cos_deeplink_v1:${raw}`).digest();
}

export function isSafeInternalPath(rawPath: string): boolean {
  const s = String(rawPath || '').trim();
  if (!s.startsWith('/') || s.startsWith('//') || s.includes('\\')) return false;
  if (/[\r\n\0]/.test(s)) return false;
  try {
    const parsed = new URL(s, 'http://localhost');
    return parsed.origin === 'http://localhost' && parsed.pathname.startsWith('/');
  } catch {
    return false;
  }
}

export function createSignedDeepLink(
  input: {
    purpose: DeepLinkPurpose;
    targetPath: string;
    entityId?: string;
    referrerUserId?: string;
    ttlSeconds?: number;
    now?: Date;
  },
  explicitEnv?: CloudflareEnv
): { ok: true; token: string; path: string; expiresAt: string; payload: SignedDeepLinkPayload } | { ok: false; error: string } {
  if (!VALID_PURPOSES.has(input.purpose)) {
    return { ok: false, error: 'Unsupported deep link purpose.' };
  }
  const cleanTarget = String(input.targetPath || '').trim();
  if (!isSafeInternalPath(cleanTarget)) {
    return { ok: false, error: 'Target path must be a safe internal relative URL.' };
  }
  const nowSec = Math.floor((input.now || new Date()).getTime() / 1000);
  const ttlRaw = Number(input.ttlSeconds);
  const ttl = Number.isFinite(ttlRaw) && ttlRaw >= 60 && ttlRaw <= 180 * 86_400
    ? Math.floor(ttlRaw)
    : DEFAULT_TTL_SECONDS[input.purpose];
  const payload: SignedDeepLinkPayload = {
    p: input.purpose,
    t: cleanTarget.slice(0, 200),
    ...(input.entityId ? { id: String(input.entityId).trim().slice(0, 80) } : {}),
    ...(input.referrerUserId ? { r: String(input.referrerUserId).trim().slice(0, 80) } : {}),
    iat: nowSec,
    exp: nowSec + ttl
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret(explicitEnv))
    .update(body)
    .digest('base64url')
    .slice(0, 22);
  const token = `${body}.${sig}`;
  return {
    ok: true,
    token,
    path: `/api/public/deep-link?token=${encodeURIComponent(token)}`,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
    payload
  };
}

export function verifySignedDeepLink(
  rawToken: string,
  explicitEnv?: CloudflareEnv,
  now: Date = new Date()
): { ok: true; payload: SignedDeepLinkPayload } | { ok: false; code: 'malformed' | 'invalid_signature' | 'expired' | 'unsafe_target' | 'invalid_purpose'; error: string } {
  const token = String(rawToken || '').trim();
  const dot = token.indexOf('.');
  if (dot <= 0 || dot !== token.lastIndexOf('.')) {
    return { ok: false, code: 'malformed', error: 'Malformed deep link token.' };
  }
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || sig.length < 16) {
    return { ok: false, code: 'malformed', error: 'Incomplete deep link token.' };
  }
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret(explicitEnv))
    .update(body)
    .digest('base64url')
    .slice(0, 22);
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, code: 'invalid_signature', error: 'Invalid or tampered deep link signature.' };
  }
  let payload: SignedDeepLinkPayload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SignedDeepLinkPayload;
  } catch {
    return { ok: false, code: 'malformed', error: 'Corrupted deep link payload.' };
  }
  if (!payload || !VALID_PURPOSES.has(payload.p)) {
    return { ok: false, code: 'invalid_purpose', error: 'Unknown deep link purpose.' };
  }
  if (!isSafeInternalPath(payload.t)) {
    return { ok: false, code: 'unsafe_target', error: 'Unsafe deep link destination blocked.' };
  }
  const nowSec = Math.floor(now.getTime() / 1000);
  if (!Number.isFinite(payload.exp) || nowSec > payload.exp) {
    return { ok: false, code: 'expired', error: 'This deep link has expired.' };
  }
  return { ok: true, payload };
}
