// Community OS — Central Environment Accessor for Cloudflare Workers & Node.js
export interface CloudflareEnv {
  ASSETS?: any;
  NODE_ENV?: string;
  APP_URL?: string;
  APP_INTERNAL_URL?: string;
  ORIGIN_URL?: string;

  // Discord
  DISCORD_APPLICATION_ID?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_PUBLIC_KEY?: string;
  DISCORD_REDIRECT_URI?: string;
  DISCORD_API_BASE_URL?: string;
  DISCORD_OAUTH_BASE_URL?: string;

  // Telegram
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_API_BASE_URL?: string;
  TELEGRAM_OIDC_CLIENT_ID?: string;
  TELEGRAM_OIDC_CLIENT_SECRET?: string;
  TELEGRAM_OIDC_BASE_URL?: string;
  TELEGRAM_OIDC_REDIRECT_URI?: string;

  // Supabase
  SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  SUPABASE_PROJECT_URL?: string;
  SUPABASE_API_URL?: string;
  SUPABASE_PUBLISHABLE_KEY?: string;
  SUPABASE_SECRET_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_SERVICE_KEY?: string;
  SUPABASE_SECRET?: string;
  SUPABASE_ANON_KEY?: string;

  // Whop
  WHOP_COMPANY_API_KEY?: string;
  WHOP_API_KEY?: string;
  WHOP_COMPANY_ID?: string;
  WHOP_WEBHOOK_SECRET?: string;
  WHOP_PRO_PLAN_ID?: string;
  WHOP_PURCHASE_URL?: string;
  WHOP_PRODUCT_URL?: string;

  // Email & Cron
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  CRON_SECRET?: string;

  [key: string]: any;
}

export const DEFAULT_VARS: Partial<CloudflareEnv> = Object.freeze({
  APP_URL: 'https://community-outcome.ghazghazibahaeddin.workers.dev',
  DISCORD_APPLICATION_ID: '1565501338597462099',
  DISCORD_REDIRECT_URI: 'https://community-outcome.ghazghazibahaeddin.workers.dev/api/discord/callback',
  TELEGRAM_BOT_USERNAME: 'CommunityOutcomeBot',
  WHOP_PRO_PLAN_ID: 'plan_EnLTk9EEABS5m',
  WHOP_PURCHASE_URL: 'https://whop.com/checkout/plan_EnLTk9EEABS5m',
  WHOP_PRODUCT_URL: 'https://whop.com/baha-1a44/community-os-pro'
});

let activeRuntimeEnv: CloudflareEnv | null = null;
const resolvedSecretBindingsCache = new Map<string, string>();

const SECRET_BINDING_KEYS = [
  'SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_KEY',
  'SUPABASE_SECRET',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_ANON_KEY',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_WEBHOOK_SECRET',
  'TELEGRAM_OIDC_CLIENT_ID',
  'TELEGRAM_OIDC_CLIENT_SECRET',
  'DISCORD_BOT_TOKEN',
  'DISCORD_CLIENT_SECRET',
  'WHOP_WEBHOOK_SECRET',
  'WHOP_COMPANY_API_KEY',
  'WHOP_API_KEY',
  'RESEND_API_KEY',
  'CRON_SECRET'
] as const;

export function setRuntimeEnv(env: CloudflareEnv): void {
  activeRuntimeEnv = env;
}

export function sanitizeEnvString(val: unknown): string {
  if (typeof val !== 'string') return '';
  let clean = val.trim();
  if (
    (clean.startsWith('"') && clean.endsWith('"') && clean.length >= 2) ||
    (clean.startsWith("'") && clean.endsWith("'") && clean.length >= 2)
  ) {
    clean = clean.slice(1, -1).trim();
  }
  return clean;
}

function isSecretStoreBinding(val: unknown): val is { get: () => Promise<string> } {
  return Boolean(
    val &&
      typeof val === 'object' &&
      typeof (val as any).get === 'function' &&
      typeof (val as any).put !== 'function' &&
      typeof (val as any).list !== 'function' &&
      typeof (val as any).delete !== 'function' &&
      typeof (val as any).fetch !== 'function'
  );
}

function mergeNonEmpty(target: CloudflareEnv, source?: Record<string, any> | null): void {
  if (!source || typeof source !== 'object') return;
  for (const rawKey of Object.keys(source)) {
    const key = rawKey.trim();
    const val = source[rawKey];
    if (typeof val === 'string') {
      const cleaned = sanitizeEnvString(val);
      if (cleaned !== '') {
        target[key] = cleaned;
      }
    } else if (isSecretStoreBinding(val)) {
      const cached = resolvedSecretBindingsCache.get(key);
      if (cached) {
        target[key] = cached;
      } else {
        target[key] = val;
      }
    } else if (val !== undefined && val !== null && val !== '') {
      target[key] = val;
    }
  }
}

function getOpenNextCloudflareEnv(): CloudflareEnv | null {
  try {
    const ctx = (globalThis as any)[Symbol.for('__cloudflare-context__')];
    if (ctx && ctx.env && typeof ctx.env === 'object') {
      return ctx.env as CloudflareEnv;
    }
  } catch {
    // Ignore outside request context
  }
  return null;
}

export function getCloudflareExecutionContext(): { waitUntil?: (promise: Promise<any>) => void } | null {
  try {
    const ctx = (globalThis as any)[Symbol.for('__cloudflare-context__')];
    if (ctx && ctx.ctx && typeof ctx.ctx.waitUntil === 'function') {
      return ctx.ctx;
    }
  } catch {
    // Ignore outside Cloudflare Workers request context
  }
  return null;
}

export function getRuntimeEnv(explicitEnv?: CloudflareEnv): CloudflareEnv {
  const merged: CloudflareEnv = { ...DEFAULT_VARS };
  const procEnv = typeof process !== 'undefined' && process.env ? (process.env as Record<string, any>) : null;
  const cfContextEnv = getOpenNextCloudflareEnv();

  // Pick up build-inlined NEXT_PUBLIC_SUPABASE_URL if only configured at build time
  const buildPublicSupabaseUrl =
    typeof process !== 'undefined' ? sanitizeEnvString(process.env.NEXT_PUBLIC_SUPABASE_URL) : '';
  if (buildPublicSupabaseUrl) {
    merged.NEXT_PUBLIC_SUPABASE_URL = buildPublicSupabaseUrl;
  }

  // Merge layers: defaults -> process.env -> Cloudflare Workers runtime env -> active -> explicit
  mergeNonEmpty(merged, procEnv);
  mergeNonEmpty(merged, cfContextEnv);
  mergeNonEmpty(merged, activeRuntimeEnv);
  mergeNonEmpty(merged, explicitEnv);

  return merged;
}

/**
 * Async environment resolver that also materializes Cloudflare Secrets Store bindings (`{ get(): Promise<string> }`)
 * into plain string values so downstream sync helpers (`getRuntimeEnv`, `getSupabaseClient`) read them cleanly.
 */
export async function resolveRuntimeEnvAsync(explicitEnv?: CloudflareEnv): Promise<CloudflareEnv> {
  const cfContextEnv = getOpenNextCloudflareEnv();
  const sources = [cfContextEnv, activeRuntimeEnv, explicitEnv].filter(
    (s): s is CloudflareEnv => Boolean(s && typeof s === 'object')
  );

  const pendingReads: Promise<void>[] = [];
  const seenPairs = new Set<string>();
  for (const src of sources) {
    const candidateKeys = new Set<string>([...SECRET_BINDING_KEYS, ...Object.keys(src)]);
    for (const key of candidateKeys) {
      if (seenPairs.has(key)) continue;
      const val = src[key];
      if (isSecretStoreBinding(val)) {
        seenPairs.add(key);
        pendingReads.push(
          Promise.resolve()
            .then(() => val.get())
            .then((secretVal) => {
              const cleaned = sanitizeEnvString(secretVal);
              if (cleaned) {
                resolvedSecretBindingsCache.set(key, cleaned);
              }
            })
            .catch(() => {
              // Ignore failed optional binding read
            })
        );
      }
    }
  }

  if (pendingReads.length > 0) {
    await Promise.all(pendingReads);
  }

  return getRuntimeEnv(explicitEnv);
}

export type SupabaseKeyRole = 'service_role' | 'anon_or_publishable' | 'unknown';

export function inspectSupabaseKeyRole(key: string): SupabaseKeyRole {
  const clean = sanitizeEnvString(key);
  if (!clean) return 'unknown';
  if (clean.startsWith('sb_secret_')) return 'service_role';
  if (clean.startsWith('sb_publishable_')) return 'anon_or_publishable';

  const parts = clean.split('.');
  if (parts.length === 3) {
    try {
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      let jsonStr = '';
      if (typeof Buffer !== 'undefined') {
        jsonStr = Buffer.from(padded, 'base64').toString('utf8');
      } else if (typeof atob === 'function') {
        jsonStr = atob(padded);
      }
      if (jsonStr) {
        const payload = JSON.parse(jsonStr);
        const role = String(payload?.role || '').toLowerCase();
        if (role === 'service_role' || role === 'supabase_admin') return 'service_role';
        if (role === 'anon' || role === 'authenticated') return 'anon_or_publishable';
      }
    } catch {
      // Non-JWT or malformed token
    }
  }
  return 'unknown';
}

export function resolveSupabaseCredentials(explicitEnv?: CloudflareEnv): {
  url: string;
  key: string;
  hasUrl: boolean;
  hasSecretKey: boolean;
  hasPublicKey: boolean;
  urlError?: string;
  keyError?: string;
} {
  const env = getRuntimeEnv(explicitEnv);
  const rawUrl = sanitizeEnvString(
    env.SUPABASE_URL ||
      env.NEXT_PUBLIC_SUPABASE_URL ||
      env.VITE_SUPABASE_URL ||
      env.SUPABASE_PROJECT_URL ||
      env.SUPABASE_API_URL
  );
  const isPlaceholderUrl = !rawUrl || rawUrl.includes('your-project');
  let validUrl = '';
  let urlError: string | undefined;

  if (!isPlaceholderUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        validUrl = rawUrl.replace(/\/$/, '');
      } else {
        urlError = 'SUPABASE_URL must use https://';
      }
    } catch {
      urlError = 'SUPABASE_URL is not a valid URL';
    }
  }

  const secretCandidates = [
    env.SUPABASE_SECRET_KEY,
    env.SUPABASE_SERVICE_ROLE_KEY,
    env.SUPABASE_SERVICE_KEY,
    env.SUPABASE_SECRET,
    env.SUPABASE_SERVICE_ROLE,
    env.SUPABASE_ADMIN_KEY,
    env.NEXT_PUBLIC_SUPABASE_SECRET_KEY
  ]
    .map((v) => sanitizeEnvString(v))
    .filter(Boolean);

  let secretKey = '';
  let sawAnonAsSecret = false;
  for (const candidate of secretCandidates) {
    const role = inspectSupabaseKeyRole(candidate);
    if (role === 'anon_or_publishable') {
      sawAnonAsSecret = true;
      continue;
    }
    secretKey = candidate;
    break;
  }

  const publicKey = sanitizeEnvString(
    env.SUPABASE_PUBLISHABLE_KEY ||
      env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      env.SUPABASE_ANON_KEY ||
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  const keyError =
    !secretKey && sawAnonAsSecret
      ? 'SUPABASE_SECRET_KEY contains a public/anon key (sb_publishable_ or role=anon). Replace it in Cloudflare Workers Secrets with your Supabase Secret key (sb_secret_... or service_role JWT).'
      : undefined;

  const isProd = env.NODE_ENV === 'production';
  const effectiveKey = isProd ? secretKey : secretKey || publicKey;

  return {
    url: validUrl,
    key: effectiveKey,
    hasUrl: Boolean(validUrl),
    hasSecretKey: Boolean(secretKey),
    hasPublicKey: Boolean(publicKey),
    urlError,
    keyError
  };
}
