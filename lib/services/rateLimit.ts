// Community OS — Sliding-Window Per-IP Rate Limiter
import { NextRequest } from 'next/server';

interface RateLimitBucket {
  timestamps: number[];
}

const buckets = new Map<string, RateLimitBucket>();
let lastCleanup = Date.now();
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

export function getClientIp(req: NextRequest): string {
  const cfConnectingIp = req.headers.get('cf-connecting-ip');
  if (cfConnectingIp) return cfConnectingIp.trim();
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  const realIp = req.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  return '127.0.0.1';
}

export function checkRateLimit(params: {
  key: string;
  limit: number;
  windowMs: number;
}): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();
  const windowStart = now - params.windowMs;

  if (now - lastCleanup > CLEANUP_INTERVAL_MS) {
    lastCleanup = now;
    for (const [k, b] of buckets.entries()) {
      const fresh = b.timestamps.filter((t) => t > windowStart);
      if (fresh.length === 0) {
        buckets.delete(k);
      } else {
        b.timestamps = fresh;
      }
    }
  }

  const bucket = buckets.get(params.key) || { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => t > windowStart);

  if (bucket.timestamps.length >= params.limit) {
    const oldest = bucket.timestamps[0] || now;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + params.windowMs - now) / 1000));
    buckets.set(params.key, bucket);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds
    };
  }

  bucket.timestamps.push(now);
  buckets.set(params.key, bucket);
  return {
    allowed: true,
    remaining: Math.max(0, params.limit - bucket.timestamps.length),
    retryAfterSeconds: 0
  };
}

export async function checkRateLimitAsync(
  params: {
    key: string;
    limit: number;
    windowMs: number;
  },
  explicitEnv?: any
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  try {
    const { resolveRuntimeEnvAsync } = await import('@/lib/env');
    await resolveRuntimeEnvAsync(explicitEnv);
    const { getSupabaseClient, isSupabaseConfigured } = await import('@/lib/db/supabase');
    if (isSupabaseConfigured(explicitEnv)) {
      const client = getSupabaseClient(explicitEnv);
      if (client) {
        const { data, error } = await client.rpc('check_rate_limit_atomic', {
          p_bucket_key: params.key,
          p_limit: params.limit,
          p_window_ms: params.windowMs
        });
        if (!error && Array.isArray(data) && data.length > 0) {
          const row = data[0];
          const resetMs = row.reset_at ? new Date(row.reset_at).getTime() - Date.now() : params.windowMs;
          const retryAfterSeconds = row.allowed ? 0 : Math.max(1, Math.ceil(resetMs / 1000));
          return {
            allowed: Boolean(row.allowed),
            remaining: Number(row.remaining || 0),
            retryAfterSeconds
          };
        }
      }
    }
  } catch {
    // Fallback cleanly to sliding-window memory limiter
  }
  return checkRateLimit(params);
}
