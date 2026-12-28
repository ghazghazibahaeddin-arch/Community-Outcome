// Community OS — Real Authentication, Persistent Hashed Sessions & Authorization Service
import crypto from 'crypto';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { getDatabase, isMembershipActive, saveDatabase } from '@/lib/db/store';
import {
  deleteSessionFromSupabase,
  deleteUserSessionsFromSupabase,
  deleteUserFromSupabase,
  findSessionByTokenHashInSupabase,
  isSupabaseConfigured,
  touchSessionInSupabase
} from '@/lib/db/supabase';
import { AuthAccount, AuthSession, User, UserRole, DevEmail } from '@/lib/types';
import { getCloudflareExecutionContext, getRuntimeEnv, CloudflareEnv } from '../env';

export function hashResetToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken || '').trim()).digest('hex');
}

export const SESSION_COOKIE_NAME = 'community_os_session';
// Centrally configurable session lifetimes (30-day idle inactivity + 90-day absolute max)
export const DEFAULT_SESSION_IDLE_DAYS = 30;
export const DEFAULT_SESSION_ABSOLUTE_DAYS = 90;
export const SESSION_IDLE_TIMEOUT_MS = DEFAULT_SESSION_IDLE_DAYS * 24 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_LIFETIME_MS = DEFAULT_SESSION_ABSOLUTE_DAYS * 24 * 60 * 60 * 1000;
export const SESSION_DURATION_MS = SESSION_IDLE_TIMEOUT_MS;
export const RESET_TOKEN_DURATION_MS = 60 * 60 * 1000; // 1 hour

export function getSessionTimingConfig(explicitEnv?: CloudflareEnv): {
  idleTimeoutMs: number;
  absoluteLifetimeMs: number;
} {
  const env = getRuntimeEnv(explicitEnv);
  const idleDaysRaw = Number(env.SESSION_IDLE_TTL_DAYS || DEFAULT_SESSION_IDLE_DAYS);
  const absDaysRaw = Number(env.SESSION_ABSOLUTE_TTL_DAYS || DEFAULT_SESSION_ABSOLUTE_DAYS);
  const idleDays = Number.isFinite(idleDaysRaw) && idleDaysRaw >= 1 ? Math.min(idleDaysRaw, 90) : DEFAULT_SESSION_IDLE_DAYS;
  const absDays = Number.isFinite(absDaysRaw) && absDaysRaw >= idleDays ? Math.min(absDaysRaw, 365) : DEFAULT_SESSION_ABSOLUTE_DAYS;
  return {
    idleTimeoutMs: Math.round(idleDays * 24 * 60 * 60 * 1000),
    absoluteLifetimeMs: Math.round(absDays * 24 * 60 * 60 * 1000)
  };
}

export interface CreatedAuthSession extends AuthSession {
  /** Raw opaque bearer cookie value returned ONCE to set the HttpOnly cookie; NEVER stored in Supabase. */
  rawToken: string;
  token: string;
}

/**
 * Determine whether the request / verified app URL uses HTTPS so cookies work on both
 * plain HTTP localhost and production HTTPS Cloudflare Workers.
 */
export function isHttpsRequest(req?: NextRequest): boolean {
  if (!req) return true;
  const forwardedProto = req.headers.get('x-forwarded-proto');
  if (forwardedProto) {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return !req.url.startsWith('http://');
  }
}

/**
 * Set persistent session cookie on a NextResponse with HttpOnly, Secure (HTTPS/prod), SameSite=Lax, Path=/,
 * explicit Max-Age and Expires aligned with the session's active inactivity deadline.
 */
export function setSessionCookie(
  res: NextResponse,
  rawToken: string,
  options?: {
    isCrossSite?: boolean;
    secure?: boolean;
    req?: NextRequest;
    expiresAt?: string | Date;
    maxAgeSeconds?: number;
  }
) {
  const isCrossSite = options?.isCrossSite ?? false;
  const secure = options?.secure ?? (options?.req ? isHttpsRequest(options.req) : true);
  const fallbackMaxAge = Math.floor(SESSION_IDLE_TIMEOUT_MS / 1000);
  let maxAge = options?.maxAgeSeconds ?? fallbackMaxAge;
  let expires = new Date(Date.now() + maxAge * 1000);
  if (options?.expiresAt) {
    const expDate = options.expiresAt instanceof Date ? options.expiresAt : new Date(options.expiresAt);
    if (!Number.isNaN(expDate.getTime())) {
      expires = expDate;
      maxAge = Math.max(60, Math.floor((expDate.getTime() - Date.now()) / 1000));
    }
  }

  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: rawToken,
    httpOnly: true,
    secure: isCrossSite ? true : secure,
    sameSite: isCrossSite ? 'none' : 'lax',
    path: '/',
    maxAge,
    expires
  });
}

/**
 * Clear session cookie on a NextResponse using matching cookie attributes
 */
export function clearSessionCookie(
  res: NextResponse,
  options?: { isCrossSite?: boolean; secure?: boolean; req?: NextRequest }
) {
  const isCrossSite = options?.isCrossSite ?? false;
  const secure = options?.secure ?? (options?.req ? isHttpsRequest(options.req) : true);
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: '',
    httpOnly: true,
    secure: isCrossSite ? true : secure,
    sameSite: isCrossSite ? 'none' : 'lax',
    path: '/',
    maxAge: 0,
    expires: new Date(0)
  });
}

export interface TelegramAuthData {
  id: number | string;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number | string;
  hash: string;
  [key: string]: string | number | undefined | null;
}

/**
 * Verify Telegram Login Widget Auth Data according to the official Telegram Bot API specification:
 * - secret_key = SHA-256(TELEGRAM_BOT_TOKEN)
 * - data_check_string = sorted key=value pairs delimited by \n (excluding hash, skipping undefined/empty optional fields)
 * - HMAC-SHA256(secret_key, data_check_string) === hash (timing-safe comparison)
 * - Reject stale (>24h), future (>5m), missing/non-numeric id or auth_date, or malformed 64-hex hash.
 */
export function verifyTelegramAuthData(
  authData: TelegramAuthData | Record<string, string | number | undefined | null>,
  botToken?: string,
  explicitEnv?: CloudflareEnv
): { valid: boolean; telegramId?: string; authDate?: number; error?: string } {
  const rawHash = authData.hash !== undefined && authData.hash !== null ? String(authData.hash).trim().toLowerCase() : '';
  if (!rawHash || !/^[a-f0-9]{64}$/.test(rawHash)) {
    return { valid: false, error: 'Missing or invalid Telegram hash signature format' };
  }

  const rawId = authData.id !== undefined && authData.id !== null ? String(authData.id).trim() : '';
  if (!rawId || !/^\d+$/.test(rawId) || Number(rawId) <= 0) {
    return { valid: false, error: 'Invalid or missing numeric Telegram user ID' };
  }

  const rawAuthDate = authData.auth_date !== undefined && authData.auth_date !== null ? String(authData.auth_date).trim() : '';
  if (!rawAuthDate || !/^\d+$/.test(rawAuthDate)) {
    return { valid: false, error: 'Invalid or missing Telegram auth_date timestamp' };
  }

  const env = getRuntimeEnv(explicitEnv);
  const token = (botToken || env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) {
    return { valid: false, error: 'TELEGRAM_BOT_TOKEN is not configured on the server' };
  }

  const authDate = Number.parseInt(rawAuthDate, 10);
  const nowSec = Math.floor(Date.now() / 1000);
  if (authDate - nowSec > 300) {
    return { valid: false, error: 'Telegram authentication timestamp is in the future' };
  }
  if (nowSec - authDate > 86400) {
    return { valid: false, error: 'Telegram authentication data has expired (>24 hours)' };
  }

  // Strictly sign official Telegram Login Widget fields only
  const allowedWidgetKeys = ['id', 'first_name', 'last_name', 'username', 'photo_url', 'auth_date'];
  const checkPairs: string[] = [];
  for (const key of allowedWidgetKeys.sort()) {
    const val = authData[key];
    if (val !== undefined && val !== null && String(val) !== '') {
      checkPairs.push(`${key}=${String(val)}`);
    }
  }
  const checkString = checkPairs.join('\n');

  const secretKey = crypto.createHash('sha256').update(token).digest();
  const expectedHmac = crypto.createHmac('sha256', secretKey).update(checkString).digest('hex');

  try {
    const isValid = crypto.timingSafeEqual(Buffer.from(rawHash, 'hex'), Buffer.from(expectedHmac, 'hex'));
    if (!isValid) {
      return { valid: false, error: 'Invalid Telegram Login Widget HMAC signature' };
    }
    return { valid: true, telegramId: rawId, authDate };
  } catch {
    return { valid: false, error: 'Cryptographic hash comparison error' };
  }
}

/**
 * Hash a password using scrypt with salt
 */
export function hashPassword(password: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

/**
 * Verify a password against stored salt and hash
 */
export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  try {
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(storedHash, 'hex'));
  } catch {
    return false;
  }
}

/**
 * Create a new user account with authentication credentials
 */
export function registerUser(params: {
  email: string;
  password: string;
  name: string;
  bio?: string;
}): { success: boolean; user?: User; error?: string } {
  const db = getDatabase();
  const normalizedEmail = params.email.trim().toLowerCase();

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(normalizedEmail)) {
    return { success: false, error: 'Invalid email address format' };
  }

  if (params.password.length < 8) {
    return { success: false, error: 'Password must be at least 8 characters long' };
  }

  if (!db.authAccounts) db.authAccounts = [];
  if (!db.users) db.users = [];

  const existingAccount = db.authAccounts.find((a) => a.email.toLowerCase() === normalizedEmail);
  if (existingAccount) {
    return { success: false, error: 'An account with this email address already exists' };
  }

  const userId = `usr_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const { salt, hash } = hashPassword(params.password);
  const now = new Date().toISOString();

  const newUser: User = {
    id: userId,
    name: params.name.trim(),
    email: normalizedEmail,
    avatar: `https://picsum.photos/seed/${userId}/200/200`,
    bio: params.bio?.trim() || 'Community member focused on collaborative outcomes.',
    platformRole: 'user',
    createdAt: now,
    identities: {},
    passport: {
      displayName: params.name.trim(),
      biography: params.bio?.trim() || 'Community member.',
      skills: [],
      interests: [],
      languages: ['English'],
      collaborationPreferences: 'Open to community collaborations.',
      portfolioLinks: [],
      isPublic: true
    },
    privacy: {
      showBio: true,
      showSkills: true,
      showVerifiedOnly: false,
      allowDiscovery: true,
      allowCrossCommunitySharing: false,
      shareableRecordIds: []
    }
  };

  const newAccount: AuthAccount = {
    id: userId,
    email: normalizedEmail,
    passwordHash: hash,
    salt,
    emailVerified: false,
    createdAt: now,
    updatedAt: now
  };

  db.users.push(newUser);
  db.authAccounts.push(newAccount);
  saveDatabase(db);
  return { success: true, user: newUser };
}

/**
 * Authenticate user by email & password
 */
export function authenticateUser(params: {
  email: string;
  password: string;
}): { success: boolean; user?: User; error?: string } {
  const db = getDatabase();
  const normalizedEmail = params.email.trim().toLowerCase();

  if (!db.authAccounts) db.authAccounts = [];
  const account = db.authAccounts.find((a) => a.email.toLowerCase() === normalizedEmail);
  if (!account) {
    return { success: false, error: 'Invalid email or password' };
  }

  const isValid = verifyPassword(params.password, account.salt, account.passwordHash);
  if (!isValid) {
    return { success: false, error: 'Invalid email or password' };
  }

  const user = db.users.find((u) => u.id === account.id);
  if (!user) {
    return { success: false, error: 'User profile not found' };
  }

  return { success: true, user };
}

/**
 * Create a persistent hashed session for a user.
 * Stores ONLY the SHA-256 hash (`tokenHash`) in `db.sessions` and Supabase; returns rawToken once for the cookie.
 */
export function createSession(
  userId: string,
  userAgent?: string,
  ip?: string,
  meta?: {
    provider?: 'telegram' | 'discord' | 'email';
    externalUserId?: string;
    env?: CloudflareEnv;
  }
): CreatedAuthSession {
  const db = getDatabase();
  if (!db.sessions) db.sessions = [];

  const { idleTimeoutMs, absoluteLifetimeMs } = getSessionTimingConfig(meta?.env);
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + idleTimeoutMs).toISOString();
  const absoluteExpiresAt = new Date(nowMs + absoluteLifetimeMs).toISOString();

  // Prune already expired or revoked sessions opportunistically
  db.sessions = db.sessions.filter(
    (s) => !s.revokedAt && s.expiresAt > nowIso && (!s.absoluteExpiresAt || s.absoluteExpiresAt > nowIso)
  );

  const storedSession: AuthSession = {
    id: `sess_${nowMs}_${crypto.randomBytes(6).toString('hex')}`,
    tokenHash,
    userId,
    provider: meta?.provider,
    externalUserId: meta?.externalUserId,
    createdAt: nowIso,
    lastActiveAt: nowIso,
    expiresAt,
    absoluteExpiresAt,
    userAgent,
    ip
  };

  db.sessions.push(storedSession);
  saveDatabase(db);
  return {
    ...storedSession,
    rawToken,
    token: rawToken
  };
}

function validateAndRefreshSessionRecord(
  session: AuthSession,
  explicitEnv?: CloudflareEnv
): { valid: boolean; refreshed: boolean } {
  if (session.revokedAt) return { valid: false, refreshed: false };
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  if (!session.expiresAt || session.expiresAt <= nowIso) {
    return { valid: false, refreshed: false };
  }
  if (session.absoluteExpiresAt && session.absoluteExpiresAt <= nowIso) {
    return { valid: false, refreshed: false };
  }

  const lastActiveMs = session.lastActiveAt ? new Date(session.lastActiveAt).getTime() : 0;
  // Slide idle window forward cleanly when > 5 minutes since last recorded activity
  if (!lastActiveMs || nowMs - lastActiveMs > 5 * 60 * 1000) {
    const { idleTimeoutMs, absoluteLifetimeMs } = getSessionTimingConfig(explicitEnv);
    const createdMs = session.createdAt ? new Date(session.createdAt).getTime() : nowMs;
    const absMs = session.absoluteExpiresAt
      ? new Date(session.absoluteExpiresAt).getTime()
      : createdMs + absoluteLifetimeMs;
    session.lastActiveAt = nowIso;
    session.expiresAt = new Date(Math.min(nowMs + idleTimeoutMs, absMs)).toISOString();
    return { valid: true, refreshed: true };
  }

  return { valid: true, refreshed: false };
}

/**
 * Synchronous in-memory session validation using SHA-256 hash comparison.
 */
export function getUserBySession(rawToken: string, explicitEnv?: CloudflareEnv): User | null {
  if (!rawToken) return null;
  const db = getDatabase();
  if (!db.sessions) return null;

  const incomingHash = hashSessionToken(rawToken);
  const session = db.sessions.find(
    (s) => s.tokenHash === incomingHash || (s.token && s.token === rawToken)
  );
  if (!session) return null;

  const check = validateAndRefreshSessionRecord(session, explicitEnv);
  if (!check.valid) return null;

  if (check.refreshed) {
    saveDatabase(db);
    if (isSupabaseConfigured(explicitEnv) && session.id) {
      const p = touchSessionInSupabase(session.id, session.lastActiveAt, session.expiresAt, explicitEnv);
      const cfCtx = getCloudflareExecutionContext();
      if (cfCtx?.waitUntil) cfCtx.waitUntil(p);
    }
  }

  return db.users.find((u) => u.id === session.userId) || null;
}

/**
 * Async session validation with direct Supabase token_hash lookup fallback on serverless cold starts.
 */
export async function getUserBySessionAsync(rawToken: string, explicitEnv?: CloudflareEnv): Promise<User | null> {
  if (!rawToken) return null;
  const cachedUser = getUserBySession(rawToken, explicitEnv);
  if (cachedUser) return cachedUser;

  if (!isSupabaseConfigured(explicitEnv)) return null;
  const incomingHash = hashSessionToken(rawToken);
  const remoteRow = await findSessionByTokenHashInSupabase(incomingHash, explicitEnv);
  if (!remoteRow || remoteRow.revoked_at) return null;

  const nowIso = new Date().toISOString();
  if (!remoteRow.expires_at || remoteRow.expires_at <= nowIso) return null;
  if (remoteRow.absolute_expires_at && remoteRow.absolute_expires_at <= nowIso) return null;

  const db = getDatabase();
  if (!db.sessions) db.sessions = [];
  const createdAt = remoteRow.created_at || nowIso;
  const hydratedSession: AuthSession = {
    id: remoteRow.id || `sess_${incomingHash.slice(0, 16)}`,
    tokenHash: remoteRow.token_hash || incomingHash,
    userId: remoteRow.user_id,
    provider: remoteRow.provider || undefined,
    externalUserId: remoteRow.external_user_id || undefined,
    createdAt,
    lastActiveAt: remoteRow.last_active_at || createdAt,
    expiresAt: remoteRow.expires_at,
    absoluteExpiresAt:
      remoteRow.absolute_expires_at || new Date(new Date(createdAt).getTime() + SESSION_ABSOLUTE_LIFETIME_MS).toISOString(),
    userAgent: remoteRow.user_agent || undefined,
    ip: remoteRow.ip || undefined
  };
  const check = validateAndRefreshSessionRecord(hydratedSession, explicitEnv);
  if (!check.valid) return null;

  db.sessions = db.sessions.filter((s) => s.id !== hydratedSession.id && s.tokenHash !== hydratedSession.tokenHash);
  db.sessions.push(hydratedSession);
  saveDatabase(db);
  if (check.refreshed && hydratedSession.id) {
    await touchSessionInSupabase(hydratedSession.id, hydratedSession.lastActiveAt, hydratedSession.expiresAt, explicitEnv);
  }

  return db.users.find((u) => u.id === hydratedSession.userId) || null;
}

/**
 * Invalidate a single session cleanly (Logout)
 */
export function destroySession(rawToken: string, explicitEnv?: CloudflareEnv): boolean {
  if (!rawToken) return false;
  const db = getDatabase();
  if (!db.sessions) return false;

  const tokenHash = hashSessionToken(rawToken);
  if (isSupabaseConfigured(explicitEnv)) {
    const p = deleteSessionFromSupabase(tokenHash, explicitEnv).catch((err) => {
      console.warn('[auth] Supabase session cleanup error:', err);
    });
    const cfCtx = getCloudflareExecutionContext();
    if (cfCtx?.waitUntil) {
      cfCtx.waitUntil(p);
    }
  }

  const initialLen = db.sessions.length;
  db.sessions = db.sessions.filter(
    (s) => s.tokenHash !== tokenHash && s.token !== rawToken
  );
  if (db.sessions.length !== initialLen) {
    saveDatabase(db);
    return true;
  }
  return false;
}

export async function destroySessionAsync(rawToken: string, explicitEnv?: CloudflareEnv): Promise<boolean> {
  if (!rawToken) return false;
  const tokenHash = hashSessionToken(rawToken);
  const removedLocal = destroySession(rawToken, explicitEnv);
  if (isSupabaseConfigured(explicitEnv)) {
    await deleteSessionFromSupabase(tokenHash, explicitEnv);
  }
  return removedLocal;
}

/**
 * Invalidate all sessions for a user (e.g. after password reset or Logout All)
 */
export function destroyAllUserSessions(userId: string, explicitEnv?: CloudflareEnv): void {
  const db = getDatabase();
  if (!db.sessions) return;
  if (isSupabaseConfigured(explicitEnv)) {
    const p = deleteUserSessionsFromSupabase(userId, explicitEnv).catch((err) => {
      console.warn('[auth] Supabase user sessions cleanup error:', err);
    });
    const cfCtx = getCloudflareExecutionContext();
    if (cfCtx?.waitUntil) {
      cfCtx.waitUntil(p);
    }
  }
  db.sessions = db.sessions.filter((s) => s.userId !== userId);
  saveDatabase(db);
}

export async function destroyAllUserSessionsAsync(userId: string, explicitEnv?: CloudflareEnv): Promise<void> {
  destroyAllUserSessions(userId, explicitEnv);
  if (isSupabaseConfigured(explicitEnv)) {
    await deleteUserSessionsFromSupabase(userId, explicitEnv);
  }
}

/**
 * Create a cryptographically secure, single-use, time-limited password reset token.
 * Stores only SHA-256 digest at rest and dispatches via Resend HTTP API when configured.
 */
export async function requestPasswordReset(
  email: string,
  appUrl: string,
  explicitEnv?: CloudflareEnv
): Promise<{
  success: boolean;
  message: string;
  deliveredVia: 'dev_mock' | 'resend';
}> {
  const db = getDatabase();
  const normalizedEmail = email.trim().toLowerCase();
  if (!db.authAccounts) db.authAccounts = [];
  if (!db.devEmails) db.devEmails = [];

  const env = getRuntimeEnv(explicitEnv);
  const isProd = env.NODE_ENV === 'production';
  const resendApiKey = env.RESEND_API_KEY?.trim();
  const emailFrom = env.EMAIL_FROM?.trim() || 'Community OS <noreply@community-os.app>';

  const account = db.authAccounts.find((a) => a.email.toLowerCase() === normalizedEmail);

  if (!account) {
    return {
      success: true,
      message: 'If that email address is in our database, we have sent a password reset link to it.',
      deliveredVia: resendApiKey ? 'resend' : 'dev_mock'
    };
  }

  const resetToken = crypto.randomBytes(32).toString('hex');
  const resetTokenHash = hashResetToken(resetToken);
  const expiry = new Date(Date.now() + RESET_TOKEN_DURATION_MS).toISOString();

  account.resetToken = resetTokenHash;
  account.resetTokenExpiry = expiry;
  account.updatedAt = new Date().toISOString();

  const baseUrl = appUrl.replace(/\/$/, '');
  const resetUrl = `${baseUrl}/auth/reset-password?token=${resetToken}`;
  const html = `<p>Hello,</p><p>You requested a password reset for your Community OS account. Click the link below to set a new password:</p><p><a href="${resetUrl}">Reset Password</a></p><p>This link expires in 1 hour.</p>`;
  const text = `You requested a password reset for your Community OS account. Visit: ${resetUrl} (Expires in 1 hour)`;

  let deliveredViaResend = false;
  let deliveryError: string | undefined;

  if (resendApiKey) {
    try {
      const resendRes = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: emailFrom,
          to: [normalizedEmail],
          subject: 'Community OS — Password Reset Request',
          html,
          text
        })
      });
      if (resendRes.ok) {
        deliveredViaResend = true;
      } else {
        const errBody = await resendRes.text().catch(() => '');
        deliveryError = `HTTP ${resendRes.status}: ${errBody.slice(0, 120)}`;
      }
    } catch (err: any) {
      deliveryError = err?.message || 'Resend network error';
    }
  }

  if (!isProd) {
    const devEmail: DevEmail = {
      id: `eml_${Date.now()}`,
      to: normalizedEmail,
      subject: 'Community OS — Password Reset Request',
      html: '<p>Password reset email dispatched. Reset link redacted from database log.</p>',
      text: 'Password reset email dispatched. Reset link redacted from database log.',
      resetUrl: '[REDACTED]',
      resetToken: '[REDACTED]',
      deliveryProvider: deliveredViaResend ? 'resend' : 'dev_inbox',
      deliveryStatus: deliveredViaResend ? 'sent' : deliveryError ? 'failed' : 'queued',
      deliveryError,
      sentAt: new Date().toISOString()
    };
    db.devEmails.unshift(devEmail);
    if (db.devEmails.length > 50) {
      db.devEmails = db.devEmails.slice(0, 50);
    }
  }
  saveDatabase(db);

  return {
    success: true,
    message: deliveredViaResend
      ? 'Password reset instructions have been dispatched to your email address.'
      : 'If that email address is registered, password reset instructions have been queued.',
    deliveredVia: deliveredViaResend ? 'resend' : 'dev_mock'
  };
}

/**
 * Verify token (via SHA-256 hash) and set new password
 */
export function resetPassword(
  token: string,
  newPassword: string,
  explicitEnv?: CloudflareEnv
): { success: boolean; error?: string } {
  if (!token || token.trim() === '') {
    return { success: false, error: 'Invalid or missing reset token' };
  }

  if (newPassword.length < 8) {
    return { success: false, error: 'New password must be at least 8 characters long' };
  }

  const db = getDatabase();
  if (!db.authAccounts) return { success: false, error: 'Account database unavailable' };

  const now = new Date().toISOString();
  const tokenDigest = hashResetToken(token);
  const account = db.authAccounts.find(
    (a) => a.resetToken === tokenDigest && a.resetTokenExpiry && a.resetTokenExpiry > now
  );

  if (!account) {
    return { success: false, error: 'Password reset token is invalid, expired, or has already been used' };
  }

  const { salt, hash } = hashPassword(newPassword);
  account.passwordHash = hash;
  account.salt = salt;
  account.resetToken = undefined;
  account.resetTokenExpiry = undefined;
  account.updatedAt = now;

  destroyAllUserSessions(account.id, explicitEnv);

  saveDatabase(db);
  return { success: true };
}

/**
 * Extract authenticated user from incoming request (Cookie or Authorization header)
 */
export async function getAuthenticatedUserFromRequest(
  req?: NextRequest,
  explicitEnv?: CloudflareEnv
): Promise<User | null> {
  let token: string | undefined;

  if (req) {
    const cookieHeader = req.cookies.get(SESSION_COOKIE_NAME);
    if (cookieHeader?.value) {
      token = cookieHeader.value;
    }
    if (!token) {
      const authHeader = req.headers.get('authorization');
      if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.substring(7).trim();
      }
    }
  } else {
    try {
      const cookieStore = await cookies();
      token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    } catch {
      // Outside request context
    }
  }

  if (!token) return null;
  return getUserBySessionAsync(token, explicitEnv);
}

/**
 * Role-Based Access Control: Get user role in a specific community
 */
export function getUserRoleInCommunity(userId: string, communityId: string): UserRole {
  const db = getDatabase();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return 'guest';

  if (user.platformRole === 'platform_admin') return 'platform_admin';

  const community = db.communities.find((c) => c.id === communityId);
  if (community && community.ownerId === userId) {
    return 'community_owner';
  }

  const membership = db.memberships.find((m) => m.communityId === communityId && m.userId === userId);
  if (membership) {
    if (!isMembershipActive(membership)) {
      return 'guest';
    }
    return membership.role;
  }

  return 'guest';
}

/**
 * Check if user is authorized to perform a specific action in a community
 */
export function isUserAuthorized(
  userId: string,
  communityId: string,
  action:
    | 'manage_community'
    | 'review_contribution'
    | 'resolve_dispute'
    | 'accept_offer'
    | 'create_request'
    | 'submit_offer'
    | 'view_community'
): boolean {
  const role = getUserRoleInCommunity(userId, communityId);

  switch (action) {
    case 'manage_community':
      return ['platform_admin', 'community_owner', 'admin'].includes(role);
    case 'review_contribution':
      return ['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer'].includes(role);
    case 'resolve_dispute':
      return ['platform_admin', 'community_owner', 'admin'].includes(role);
    case 'accept_offer':
      return role !== 'guest';
    case 'create_request':
    case 'submit_offer':
    case 'view_community':
      return role !== 'guest';
    default:
      return false;
  }
}

/**
 * Pre-check whether a user account may be deleted (exists and is not sole owner of a community).
 */
export function canDeleteUserAccount(userId: string): { success: boolean; error?: string } {
  const db = getDatabase();
  const userIndex = db.users.findIndex((u) => u.id === userId);
  if (userIndex === -1) {
    return { success: false, error: 'User account not found' };
  }
  const ownedCommunities = (db.communities || []).filter((c) => c.ownerId === userId);
  if (ownedCommunities.length > 0) {
    return {
      success: false,
      error: `Cannot delete account while you are sole owner of ${ownedCommunities.map((c) => c.name).join(', ')}. Transfer community ownership first.`
    };
  }
  return { success: true };
}

/**
 * Permanently delete or anonymize a user account, revoking all active sessions and credentials.
 */
export function deleteUserAccount(
  userId: string,
  explicitEnv?: CloudflareEnv,
  options?: { skipRemoteDelete?: boolean }
): { success: boolean; error?: string } {
  const check = canDeleteUserAccount(userId);
  if (!check.success) return check;

  const db = getDatabase();
  const userIndex = db.users.findIndex((u) => u.id === userId);
  if (userIndex === -1) {
    return { success: false, error: 'User account not found' };
  }

  destroyAllUserSessions(userId, explicitEnv);
  if (db.authAccounts) {
    db.authAccounts = db.authAccounts.filter((a) => a.id !== userId);
  }
  if (db.identityChallenges) {
    db.identityChallenges = db.identityChallenges.filter((c) => c.userId !== userId);
  }
  if (db.notifications) {
    db.notifications = db.notifications.filter((n) => n.userId !== userId);
  }
  if (db.memberships) {
    db.memberships = db.memberships.filter((m) => m.userId !== userId);
  }
  if (db.externalAuthAccounts) {
    db.externalAuthAccounts = db.externalAuthAccounts.filter((a) => a.userId !== userId);
  }
  if (db.externalMemberships) {
    db.externalMemberships = db.externalMemberships.filter((em) => em.userId !== userId);
  }

  db.users.splice(userIndex, 1);
  if (!options?.skipRemoteDelete && isSupabaseConfigured(explicitEnv)) {
    const p = deleteUserFromSupabase(userId, explicitEnv)
      .then((res) => {
        if (!res.ok) console.warn('[deleteUserAccount] remote delete failed:', userId, res.error);
      })
      .catch((err) => {
        console.warn('[deleteUserAccount] remote delete threw:', userId, err?.message || err);
      });
    const cfCtx = getCloudflareExecutionContext();
    if (cfCtx?.waitUntil) cfCtx.waitUntil(p);
  }
  if (!db.auditLogs) db.auditLogs = [];
  db.auditLogs.unshift({
    id: `aud_del_${Date.now()}`,
    communityId: 'all',
    actorId: 'system_privacy',
    action: 'account_deleted',
    details: `Account ${userId} permanently deleted by user request.`,
    timestamp: new Date().toISOString()
  });

  saveDatabase(db);
  return { success: true };
}
